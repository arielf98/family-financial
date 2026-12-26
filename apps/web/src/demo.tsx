import { createRoot } from "react-dom/client";
import { Brand } from "./ui";
import "./style.css";
createRoot(document.getElementById("root")!).render(
  <main className="page">
    <Brand />
    <h1>Pratinjau · Preview</h1>
    <p>
      Data contoh, tanpa koneksi API.{" "}
      <span lang="en">Synthetic data only. No API connection.</span>
    </p>
    <section className="card">
      <h2>Saldo keluarga · Family balance</h2>
      <strong>Rp1.117.500</strong>
      <p>Bank · Rp617.500</p>
      <p>Tunai · Cash · Rp500.000</p>
    </section>
  </main>,
);
