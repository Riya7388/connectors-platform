export const DRAFT_STORAGE_KEY = "becomeMentor_draft";
export const GENIE_STORAGE_KEY = "mentor_genie_history";

/** On a shared computer the next person must not find these. */
export const clearPersonalData = () => {
  localStorage.removeItem(DRAFT_STORAGE_KEY);
  sessionStorage.removeItem(GENIE_STORAGE_KEY);
};
