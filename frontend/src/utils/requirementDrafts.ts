import keycloak from "../auth/keycloak";

// Step 1 changes are kept in this browser until they're saved (D-044), so a
// reload, a closed tab or a crash doesn't lose them — above all text the AI read,
// which costs money. The server copy still changes only on Save / Draft
// scenarios: every AI step and the "text changed after drafting" warning use it.
// Files themselves aren't kept (only their names and text blocks).

export type DraftAttachment = {
  fileName: string;
  size: number | null;
  // The text block the file added to the details, so removing it still works
  block: string | null;
  readByAi?: boolean;
};

export type RequirementDraft = {
  savedAt: string;
  // The saved requirement's updatedAt when the draft started; null for a new one
  baseUpdatedAt: string | null;
  form: { title: string; text: string; techniques: string[] };
  attachments: DraftAttachment[];
};

const PREFIX = "requirement-draft:v1:";
const MAX_AGE_MS = 14 * 24 * 60 * 60 * 1000;

// The logged-in user (Keycloak "sub"): two users on one browser never share drafts
const currentUserId = () => keycloak.tokenParsed?.sub ?? null;

// "new" for a requirement that hasn't been saved yet
function draftKey(projectId: number, number: number | null) {
  const userId = currentUserId();

  return userId ? `${PREFIX}${userId}:${projectId}:${number ?? "new"}` : null;
}

// Storage can be missing or full (private window, blocked site data): then there
// is simply no draft, never an error
function storage(): Storage | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

function keysStartingWith(store: Storage, prefix: string) {
  const keys: string[] = [];

  for (let index = 0; index < store.length; index++) {
    const key = store.key(index);

    if (key?.startsWith(prefix)) {
      keys.push(key);
    }
  }

  return keys;
}

function removeOldDrafts(store: Storage) {
  for (const key of keysStartingWith(store, PREFIX)) {
    try {
      const { savedAt } = JSON.parse(store.getItem(key) ?? "{}") as Partial<RequirementDraft>;

      if (!savedAt || Date.now() - Date.parse(savedAt) > MAX_AGE_MS) {
        store.removeItem(key);
      }
    } catch {
      store.removeItem(key);
    }
  }
}

export function saveDraft(
  projectId: number,
  number: number | null,
  draft: Omit<RequirementDraft, "savedAt">
) {
  const key = draftKey(projectId, number);
  const store = storage();

  if (!key || !store) {
    return;
  }

  try {
    store.setItem(key, JSON.stringify({ ...draft, savedAt: new Date().toISOString() }));
  } catch {
    // Full storage: the page still works, only without a draft
  }
}

export function loadDraft(projectId: number, number: number | null): RequirementDraft | null {
  const key = draftKey(projectId, number);
  const store = storage();

  if (!key || !store) {
    return null;
  }

  try {
    removeOldDrafts(store);
    const value = store.getItem(key);
    const draft = value ? (JSON.parse(value) as RequirementDraft) : null;

    return draft?.form && Array.isArray(draft.attachments) ? draft : null;
  } catch {
    return null;
  }
}

export function clearDraft(projectId: number, number: number | null) {
  const key = draftKey(projectId, number);

  try {
    if (key) {
      storage()?.removeItem(key);
    }
  } catch {
    // Nothing to clean up
  }
}

// On logout: this user's drafts leave the browser (shared computers)
export function clearUserDrafts() {
  const userId = currentUserId();
  const store = storage();

  if (!userId || !store) {
    return;
  }

  try {
    for (const key of keysStartingWith(store, `${PREFIX}${userId}:`)) {
      store.removeItem(key);
    }
  } catch {
    // Nothing to clean up
  }
}
