import { useTranslation } from "react-i18next";

// "Restored your unsaved changes from 14:32 · Discard" (D-044)
function DraftRestoredNote({
  savedAt,
  changedSince,
  onDiscard,
  disabled,
}: {
  savedAt: string;
  // The saved requirement changed after this draft was started
  changedSince: boolean;
  onDiscard: () => void;
  disabled: boolean;
}) {
  const { t, i18n } = useTranslation();
  const when = new Date(savedAt);
  const sameDay = when.toDateString() === new Date().toDateString();
  const time = when.toLocaleString(i18n.language, {
    ...(sameDay ? {} : { day: "numeric", month: "short" }),
    hour: "2-digit",
    minute: "2-digit",
  });

  return (
    <div
      role="status"
      className="mx-auto flex max-w-3xl flex-wrap items-center justify-between gap-x-4 gap-y-1 rounded-2xl bg-brand-soft/70 px-4 py-3 text-sm text-gray-700"
    >
      <p>
        {t("requirementDraft.restored", { time })}
        {changedSince && <span className="block text-xs">{t("requirementDraft.changedSince")}</span>}
      </p>
      <button
        type="button"
        onClick={onDiscard}
        disabled={disabled}
        className="font-medium text-brand-strong underline-offset-2 hover:underline disabled:opacity-50"
      >
        {t("requirementDraft.discard")}
      </button>
    </div>
  );
}

export default DraftRestoredNote;
