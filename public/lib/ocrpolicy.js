/* Which scanned files are worth reading with OCR during a library sync.

   Only certificates: the register needs their standard, issuer and expiry dates. Plans
   and drawings are mostly images; OCR gets little from them and a large drawing can
   take many minutes. They stay in the library by name and folder, and reviewers attach
   them to a bid as supporting documents. Used by the sync page and by the Worker, which
   asks for scanned certificates to be read again when OCR is on. */
const CERT_FOLDER = /(^|\/)certific/i;
const CERT_NAME = /certif|certificate|\biso[\s_-]*\d{4,5}|tia[\s_-]*942|\bpci|\bsoc[\s_-]*[12]\b|uptime|\btier\b|accredit|phivolcs|fault[\s_-]*line|\bpermit\b|\brating\b|\baoc\b|\bcoc\b/i;
const PLAN = /\.(dwg|dxf|rvt|vsdx?)$|(^|\/)plans?\//i;

export function ocrWorthy(path) {
  const p = String(path || "");
  const name = p.split("/").pop();
  if (CERT_NAME.test(name)) return true;
  if (PLAN.test(p)) return false;
  return CERT_FOLDER.test(p);
}
