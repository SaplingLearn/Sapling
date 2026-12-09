/**
 * What a document upload may be, checked in the browser before it is sent:
 * the server's own rules (backend/routes/documents.py `ALLOWED_EXTENSIONS`,
 * `MAX_FILE_SIZE`), which still decide. Used by the upload modal and the
 * guided onboarding's first-map step.
 */
export const UPLOAD_ACCEPT = ".pdf,.docx,.pptx,.xlsx";
export const UPLOAD_ALLOWED = /\.(pdf|docx|pptx|xlsx)$/i;
export const UPLOAD_MAX_BYTES = 100 * 1024 * 1024;
