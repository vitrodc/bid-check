/* The OneDrive folders presales shared for the evidence library. `web` is the folder's
   address in OneDrive; a file opens at web + "/" + its relative path, and SharePoint
   still applies its own permissions, so a link only works for people the folder is
   shared with. `folder` is the name the synced folder should have on disk. */
export const SOURCES = {
  "plans-certs": {
    id: "plans-certs",
    label: "VITRO Plans and Certification Database",
    folder: "VITRO Plans and Certification Database",
    owner: "Presales (shared by Richard Allen S. Kho)",
    web: "https://vitrodc-my.sharepoint.com/personal/rskho_vitrodc_com/Documents/VITRO%20Plans%20and%20Certification%20Database",
  },
  specs: {
    id: "specs",
    label: "VITRO Specifications",
    folder: "VITRO Specifications",
    owner: "Presales (shared by Richard Allen S. Kho)",
    web: "https://vitrodc-my.sharepoint.com/personal/rskho_vitrodc_com/Documents/VITRO%20Documents/Others%20Functions/VITRO%20Specifications",
  },
};

export function fileUrl(sourceId, path) {
  const s = SOURCES[sourceId];
  if (!s) return null;
  return s.web + "/" + path.split("/").map(encodeURIComponent).join("/") + "?web=1";
}
