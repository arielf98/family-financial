# Validate local YAML and shell syntax without credentials or an Actions runner.
require "yaml"
require "open3"

paths = Dir[".github/{workflows/*.yml,actions/*/action.yml}"]
abort "Workflow count" unless paths.size == 7
paths.each do |path|
  doc = YAML.safe_load(File.read(path))
  if path.end_with?("/quality/action.yml")
    commands = doc.fetch("runs").fetch("steps").map { |step| step["run"].to_s }.join("\n").lines.map(&:strip)
    required = ["audit --audit-level high", "lint", "format:check", "typecheck", "test", "db:migrate:local", "test:integration", "build", "test:recovery", "test:ops", "test:e2e"]
    required.each { |command| abort "Missing check" unless commands.include?("pnpm " + command) }
    abort "Deployment authority in checks" if File.read(path).match?(/secrets\.|--remote|continue-on-error|pull_request_target/)
  end
  groups = doc["jobs"] || {"action" => doc.fetch("runs")}
  if doc["jobs"]
    abort "Permissions" unless doc["permissions"] == {"contents"=>"read"}
    abort "Unsafe trigger" if (doc["on"] || doc[true]).key?("pull_request_target")
  end
  groups.each_value do |job|
    Array(job["steps"]).each do |step|
      if step["uses"] && !step["uses"].start_with?("./")
        abort "Unpinned action" unless step["uses"].match?(/@[a-f0-9]{40}$/)
      end
      next unless step["run"]
      abort "Shell expression" if step["run"].include?('$'+'{{')
      _, _, status = Open3.capture3("bash", "-n", stdin_data: step["run"])
      abort "Shell syntax" unless status.success?
    end
  end
end
lock = YAML.safe_load(File.read("pnpm-lock.yaml")).fetch("packages")
lock.each_value do |entry|
  resolution = entry.fetch("resolution")
  abort "Unexpected package source" unless resolution.keys == ["integrity"] && resolution["integrity"].match?(/^sha512-[a-zA-Z0-9+\/]{86}==$/)
end
puts "YAML, shell and #{lock.size} pinned package integrity records verified"

# Never include matching paths, lines or values in check output.
list, status = Open3.capture2("git", "ls-files", "-z", "--cached", "--others", "--exclude-standard")
abort "File enumeration failed" unless status.success?
paths = list.split("\0").select { |p| File.file?(p) && !File.symlink?(p) }
paths.each do |path|
  next if path.end_with?(".example")
  abort "Sensitive file in repository" if path.match?(%r{(?:^|/)(?:\.env(?:\..*)?|\.dev\.vars.*|.*\.(?:pem|asc|key|gpg|p12|sqlite3?|csv|db))$}i)
  abort "SQL outside migrations" if path.end_with?(".sql") && !path.match?(%r{\Apackages/database/migrations/\d+_\w+\.sql\z})
  content = File.binread(path)
  next if content.include?("\0")
  abort "Possible credential in repository" if content.match?(/-----BEGIN (?:[A-Z]+ )*PRIVATE KEY(?: BLOCK)?-----|msf_[0-9a-f-]{36}\.[a-f0-9]{64}|(?:ghp_|github_pat_)[a-zA-Z0-9_]{30,}|CLOUDFLARE_API_TOKEN\s*=\s*["']?[a-zA-Z0-9_-]{24,}/)
end
puts "Sensitive file and credential pattern checks passed"
