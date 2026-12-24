/** Opens LinkedIn's own form with these details filled in. Nothing is sent before the graduate clicks, and nothing is added before they save. */
export function linkedInUrl(degree: { id: string; title: string; institution: string | null; issueDate: string | null }, site: string): string {
  const date = degree.issueDate && new Date(degree.issueDate); // midnight UTC, so read as UTC
  const query = new URLSearchParams({
    startTask: "CERTIFICATION_NAME",
    name: degree.title,
    ...(degree.institution && { organizationName: degree.institution }),
    ...(date && { issueYear: String(date.getUTCFullYear()), issueMonth: String(date.getUTCMonth() + 1) }),
    certUrl: `${site}/verify/${degree.id}`,
    certId: degree.id,
  });
  return `https://www.linkedin.com/profile/add?${query.toString().replaceAll("+", "%20")}`; // LinkedIn's own examples write spaces this way
}
