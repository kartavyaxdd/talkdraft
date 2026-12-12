import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "../ui/button";
import type { CalendarActionState } from "../../types/calendar";

export function CalendarActions() {
  const { t } = useTranslation();
  const [state, setState] = useState<CalendarActionState | null>(null);
  const [userName, setUserName] = useState("");
  const [mode, setMode] = useState<"review" | "auto">("review");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  useEffect(() => {
    let alive = true;
    let revision = 0;
    const load = async (initial = false) => {
      const request = ++revision;
      try {
        const next = await window.electronAPI.gcalActionsGet();
        if (!alive || request !== revision) return;
        setState(next);
        if (initial) {
          setUserName(next.userName);
          setMode(next.calendarSync.mode);
        }
      } catch {
        if (alive && request === revision) setMessage(t("calendarActions.failed"));
      }
    };
    void load(true);
    const unsubscribe = window.electronAPI.onGcalConnectionChanged?.(() => {
      setState(null);
      setUserName("");
      setMode("review");
      setMessage("");
      void load(true);
    });
    const timer = setInterval(() => void load(), 10000);
    return () => {
      alive = false;
      clearInterval(timer);
      unsubscribe?.();
    };
  }, [t]);

  const update = async (operation: () => Promise<CalendarActionState>) => {
    setBusy(true);
    setMessage("");
    try {
      const next = await operation();
      if (!Array.isArray(next.jobs)) throw new Error("Calendar action update failed");
      setState(next);
      setMessage(t("calendarActions.saved"));
    } catch {
      setMessage(t("calendarActions.failed"));
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="space-y-3 p-4 text-xs" aria-label={t("calendarActions.title")}>
      <h3 className="font-semibold">{t("calendarActions.title")}</h3>
      <p className="text-secondary">{t("calendarActions.help")}</p>
      <label className="block space-y-1">
        <span>{t("calendarActions.userName")}</span>
        <input
          dir="auto"
          className="block w-full rounded border bg-surface-primary p-2"
          value={userName}
          maxLength={200}
          onChange={(event) => setUserName(event.target.value)}
        />
      </label>
      <label className="block space-y-1">
        <span>{t("calendarActions.mode")}</span>
        <select
          className="block w-full rounded border bg-surface-primary p-2"
          value={mode}
          onChange={(event) => setMode(event.target.value as "review" | "auto")}
        >
          <option value="review">{t("calendarActions.review")}</option>
          <option value="auto">{t("calendarActions.auto")}</option>
        </select>
      </label>
      <Button
        size="sm"
        disabled={busy || !state}
        onClick={() =>
          void update(() =>
            window.electronAPI.gcalActionsSettings({ userName, calendarSync: { mode } })
          )
        }
      >
        {t("calendarActions.save")}
      </Button>
      <p role="status">{message}</p>
      {state?.jobs.length === 0 && <p className="text-secondary">{t("calendarActions.empty")}</p>}
      {state?.jobs.map((job) => (
        <div className="space-y-2 rounded border p-3" key={job.key}>
          <p>{job.event.summary}</p>
          <p className="text-secondary whitespace-pre-line">{job.event.description}</p>
          <p>
            <bdi>{job.email}</bdi>
            {" · "}
            {job.event.start.date || new Date(job.event.start.dateTime!).toLocaleString()}
          </p>
          {job.status === "pending" ? (
            <div className="flex gap-2">
              <Button
                size="sm"
                disabled={busy}
                onClick={() =>
                  void update(() => window.electronAPI.gcalActionsReview(job.key, true))
                }
              >
                {t("calendarActions.approve")}
              </Button>
              <Button
                size="sm"
                variant="ghost"
                disabled={busy}
                onClick={() =>
                  void update(() => window.electronAPI.gcalActionsReview(job.key, false))
                }
              >
                {t("calendarActions.dismiss")}
              </Button>
            </div>
          ) : (
            <p role="status">{t(job.error ? "calendarActions.retry" : "calendarActions.queued")}</p>
          )}
        </div>
      ))}
    </section>
  );
}
