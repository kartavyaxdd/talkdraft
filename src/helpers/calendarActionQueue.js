const fs = require("fs");
const path = require("path");
const { actionJobs } = require("./calendarActionItems");

class CalendarActionQueue {
  constructor(file, send, { now = Date.now, log = () => {} } = {}) {
    this.file = file;
    this.send = send;
    this.now = now;
    this.log = log;
    this.state = {
      userName: "",
      calendarSync: { mode: "review" },
      jobs: [],
      synced: [],
      dismissed: [],
    };
    try {
      this.state = JSON.parse(fs.readFileSync(file, "utf8"));
    } catch (error) {
      // Never overwrite a corrupt queue and silently lose approved work.
      if (error.code !== "ENOENT") throw error;
    }
  }

  save() {
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    fs.writeFileSync(`${this.file}.tmp`, JSON.stringify(this.state), { mode: 0o600 });
    fs.renameSync(`${this.file}.tmp`, this.file);
  }

  settings({ userName, calendarSync }) {
    if (
      typeof userName !== "string" ||
      userName.length > 200 ||
      !["review", "auto"].includes(calendarSync?.mode)
    )
      throw new Error("Invalid calendar action settings");
    this.state.userName = userName.trim();
    this.state.calendarSync = { mode: calendarSync.mode };
    // Changing mode never implicitly approves existing review items.
    this.save();
  }

  enqueue(note, email) {
    const known = new Set([
      ...this.state.synced,
      ...this.state.dismissed,
      ...this.state.jobs.map((job) => job.key),
    ]);
    for (const job of actionJobs(note, this.state.userName, new Date(this.now()))) {
      if (known.has(job.key)) continue;
      this.state.jobs.push({
        ...job,
        email,
        status: this.state.calendarSync.mode === "auto" ? "approved" : "pending",
        attempts: 0,
        nextAttempt: 0,
      });
      known.add(job.key);
    }
    this.save();
  }

  review(key, approve) {
    const job = this.state.jobs.find((item) => item.key === key && item.status === "pending");
    if (!job) throw new Error("Pending calendar action not found");
    if (approve) job.status = "approved";
    else {
      this.state.dismissed.push(key);
      this.state.jobs = this.state.jobs.filter((item) => item !== job);
    }
    this.save();
  }

  async retry(signal) {
    if (this.running) return;
    this.running = true;
    try {
      for (const job of [...this.state.jobs]) {
        if (signal?.aborted) return;
        if (job.status !== "approved" || job.nextAttempt > this.now()) continue;
        try {
          if (!this.state.synced.includes(job.key)) await this.send(job, signal);
          this.state.synced.push(job.key);
          this.state.jobs = this.state.jobs.filter((item) => item !== job);
        } catch (error) {
          if (signal?.aborted) return;
          // Auth, permissions and rate limits need reconnect/retry, not data loss.
          if ([400, 404, 422].includes(error.statusCode)) {
            this.log("Dropping invalid calendar action", {
              key: job.key,
              status: error.statusCode,
            });
            this.state.dismissed.push(job.key);
            this.state.jobs = this.state.jobs.filter((item) => item !== job);
          } else {
            job.attempts += 1;
            job.nextAttempt =
              this.now() + Math.min(3600000, 60000 * 2 ** Math.min(job.attempts - 1, 6));
            job.error = error.message;
          }
        }
        this.save();
      }
    } finally {
      this.running = false;
    }
  }
}

module.exports = CalendarActionQueue;
