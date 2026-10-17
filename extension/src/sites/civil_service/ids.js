// The address of a Civil Service Jobs advert. The site's pages carry session
// ids in their addresses, so the one thing that names an advert is its job code
// (the jcode in /csr/jobs.cgi?jcode=<id>); an address is rebuilt from it and
// never copied from the page.

export const ORIGIN = "https://www.civilservicejobs.service.gov.uk";

const CODE = /^\d{3,12}$/;

/** The job code an address names, or "" when it names none (or names a code
 * that is not all digits). */
export function jcodeFromHref(href, base) {
  try {
    const value = new URL(String(href || ""), base || ORIGIN + "/").searchParams.get("jcode");
    return value && CODE.test(value) ? value : "";
  } catch {
    return "";
  }
}

/** The advert's own address, rebuilt from its job code. */
export function advertUrl(code) {
  return ORIGIN + "/csr/jobs.cgi?jcode=" + code;
}
