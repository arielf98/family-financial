import { Hono } from "hono";
import { z } from "zod";
import {
  generateRegistrationOptions,
  generateAuthenticationOptions,
  verifyRegistrationResponse,
  verifyAuthenticationResponse,
} from "@simplewebauthn/server";
import { isoBase64URL } from "@simplewebauthn/server/helpers";
import {
  body,
  denied,
  digest,
  fresh,
  identify,
  now,
  ok,
  throttle,
  token,
  type Config,
  type Ctx,
} from "./core";
import { seedCategories } from "./seed";

const begin = z.discriminatedUnion("purpose", [
  z.strictObject({ purpose: z.literal("login") }),
  z.strictObject({
    purpose: z.literal("register"),
    code: z.string().regex(/^[a-f0-9]{64}$/),
  }),
  z.strictObject({ purpose: z.literal("spare") }),
]);
const responseFields = z.object({ clientDataJSON: z.string().min(1) });
const credentialFields = z.object({
  id: z.string().min(1).max(1400),
  type: z.literal("public-key"),
  rawId: z.string(),
  clientExtensionResults: z.object({}),
});
const finish = z.discriminatedUnion("purpose", [
  z.strictObject({
    purpose: z.literal("login"),
    handle: z.uuid(),
    credential: credentialFields.extend({
      response: responseFields.extend({
        authenticatorData: z.string(),
        signature: z.string(),
        userHandle: z.string(),
      }),
    }),
  }),
  z.strictObject({
    purpose: z.enum(["register", "spare"]),
    handle: z.uuid(),
    credential: credentialFields.extend({
      response: responseFields.extend({ attestationObject: z.string() }),
    }),
  }),
]);
type Claim = { challenge: string; principal: string };
const api = new Hono<Config>();
async function constrain(c: Ctx) {
  await throttle(
    c,
    "auth",
    c.req.header("CF-Connecting-IP") ?? "local",
    40,
    600,
  );
}
api.post("/options", async (c) => {
  await constrain(c);
  const input = await body(c, begin);
  const db = c.env.DB,
    origin = c.env.APP_ORIGIN,
    rpID = new URL(origin).hostname;
  const handle = crypto.randomUUID();
  let principal = "",
    name = "",
    uid: string = handle;
  if (input.purpose === "register") {
    principal = await digest(input.code);
    const invite = await db
      .prepare(
        "SELECT name FROM invitations WHERE digest=? AND claimed IS NULL AND expires>unixepoch()",
      )
      .bind(principal)
      .first<{ name: string }>();
    if (!invite) throw denied();
    name = invite.name;
  } else if (input.purpose === "spare") {
    const member = await identify(c);
    fresh(c);
    principal = c.var.digest;
    name = member.name;
    uid = member.id;
  }
  const options =
    input.purpose === "login"
      ? await generateAuthenticationOptions({
          rpID,
          userVerification: "required",
        })
      : await generateRegistrationOptions({
          rpID,
          rpName: "My Small Family",
          userID: new TextEncoder().encode(uid),
          userName: name + " · " + uid.slice(0, 6),
          userDisplayName: name,
          attestationType: "none",
          authenticatorSelection: {
            residentKey: "required",
            userVerification: "required",
          },
          excludeCredentials:
            input.purpose === "spare"
              ? (
                  await db
                    .prepare("SELECT id FROM passkeys WHERE member=?")
                    .bind(uid)
                    .all<{ id: string }>()
                ).results
              : [],
        });
  await db.batch([
    ...["challenges", "sessions", "limits"].map((table) =>
      db.prepare("DELETE FROM " + table + " WHERE expires<=unixepoch()"),
    ),
    db
      .prepare(
        "INSERT INTO challenges(id,challenge,purpose,principal,origin,expires) VALUES(?,?,?,?,?,?)",
      )
      .bind(
        handle,
        options.challenge,
        input.purpose,
        principal,
        origin,
        now() + 120,
      ),
  ]);
  return ok(c, { options, handle });
});
api.post("/verify", async (c) => {
  await constrain(c);
  const { purpose, handle, credential } = await body(c, finish);
  const db = c.env.DB;
  const claim = await db
    .prepare(
      "DELETE FROM challenges WHERE id=? AND purpose=? AND origin=? AND expires>unixepoch() RETURNING challenge,principal",
    )
    .bind(handle, purpose, c.env.APP_ORIGIN)
    .first<Claim>();
  if (!claim || credential.id !== credential.rawId) throw denied();
  const checks = {
    expectedOrigin: c.env.APP_ORIGIN,
    expectedRPID: new URL(c.env.APP_ORIGIN).hostname,
    expectedChallenge: claim.challenge,
    requireUserVerification: true,
  };
  const statements: D1PreparedStatement[] = [];
  let uid: string = handle;
  if (purpose === "login") {
    const key = await db
      .prepare(
        "SELECT member,public_key,counter FROM passkeys JOIN members ON members.id=passkeys.member WHERE passkeys.id=? AND members.disabled=0",
      )
      .bind(credential.id)
      .first<{ member: string; public_key: string; counter: number }>();
    if (!key) throw denied();
    const response = credential;
    if (
      response.response.userHandle !== isoBase64URL.fromUTF8String(key.member)
    )
      throw denied();
    const result = await verifyAuthenticationResponse({
      ...checks,
      response,
      credential: {
        id: credential.id,
        publicKey: isoBase64URL.toBuffer(key.public_key),
        counter: key.counter,
      },
    }).catch(() => null);
    if (!result?.verified || !result.authenticationInfo.userVerified)
      throw denied();
    uid = key.member;
    statements.push(
      db
        .prepare(
          "UPDATE passkeys SET counter=? WHERE id=? AND member=? AND counter=?",
        )
        .bind(
          result.authenticationInfo.newCounter,
          credential.id,
          uid,
          key.counter,
        ),
    );
  } else {
    if (purpose === "spare") {
      const session = await identify(c);
      fresh(c);
      if (claim.principal !== c.var.digest) throw denied();
      uid = session.id;
    }
    const result = await verifyRegistrationResponse({
      ...checks,
      response: credential,
    }).catch(() => null);
    if (!result?.verified || !result.registrationInfo.userVerified)
      throw denied();
    const key = result.registrationInfo.credential;
    if (purpose === "register") {
      const entry = await db
        .prepare(
          "SELECT workspace,role FROM invitations WHERE digest=? AND claimed IS NULL AND expires>unixepoch()",
        )
        .bind(claim.principal)
        .first<{ workspace: string; role: string }>();
      if (!entry) throw denied();
      statements.push(
        db
          .prepare(
            `INSERT INTO members(id,workspace,name,role)
    SELECT ?,workspace,name,role FROM invitations WHERE digest=? AND claimed IS NULL AND expires>unixepoch()
    AND (SELECT count(*) FROM members WHERE workspace=invitations.workspace AND disabled=0)<30 AND ((role='owner' AND NOT EXISTS(SELECT 1 FROM members WHERE workspace=invitations.workspace))
    OR EXISTS(SELECT 1 FROM members WHERE id=issuer AND role='owner' AND disabled=0))`,
          )
          .bind(uid, claim.principal),
        db
          .prepare(
            "UPDATE invitations SET claimed=unixepoch() WHERE digest=? AND claimed IS NULL",
          )
          .bind(claim.principal),
        db
          .prepare("UPDATE workspaces SET revision=revision+1 WHERE id=?")
          .bind(entry.workspace),
      );
      if (entry.role === "owner")
        statements.push(seedCategories(db, entry.workspace));
    }
    statements.push(
      db
        .prepare(
          `INSERT INTO passkeys(id,member,public_key,counter) VALUES(?,(SELECT id FROM members WHERE id=? AND disabled=0
   AND (?='register' OR EXISTS(SELECT 1 FROM sessions WHERE digest=? AND member=members.id AND expires>unixepoch() AND created>=unixepoch()-300))),?,?)`,
        )
        .bind(
          key.id,
          uid,
          purpose,
          claim.principal,
          isoBase64URL.fromBuffer(key.publicKey),
          key.counter,
        ),
    );
  }
  const secret = token();
  // changes() guards the credential update or insertion. A failed guard violates NOT NULL and rolls the batch back.
  statements.push(
    db
      .prepare(
        `INSERT INTO audit(id,workspace,actor,action,resource,created,request_id)
 VALUES(?,(SELECT workspace FROM members WHERE id=? AND disabled=0 AND changes()=1),?,?,?,unixepoch(),?)`,
      )
      .bind(crypto.randomUUID(), uid, uid, purpose, uid, c.var.requestId),
  );
  if (purpose !== "spare")
    statements.push(
      db
        .prepare(
          "INSERT INTO sessions(digest,member,created,expires) VALUES(?,?,unixepoch(),unixepoch()+900)",
        )
        .bind(await digest(secret), uid),
    );
  await db.batch(statements);
  return ok(c, purpose === "spare" ? { added: true } : { token: secret });
});
api.get("/session", async (c) => ok(c, await identify(c)));
api.post("/logout", async (c) => {
  await identify(c);
  const { all } = await body(c, z.strictObject({ all: z.boolean() }));
  const { id, workspace } = c.var.session;
  await c.env.DB.batch([
    c.env.DB.prepare(
      "DELETE FROM sessions WHERE member=? AND (digest=? OR ?=1)",
    ).bind(id, c.var.digest, Number(all)),
    c.env.DB.prepare(
      "INSERT INTO audit(id,workspace,actor,action,resource,created,request_id) VALUES(?,?,?,?,?,unixepoch(),?)",
    ).bind(
      crypto.randomUUID(),
      workspace,
      id,
      all ? "logout-all" : "logout",
      id,
      c.var.requestId,
    ),
  ]);
  return ok(c, { revoked: true });
});
export default api;
