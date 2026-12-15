import { gunzipSync } from "node:zlib";

const source = "https://maglard-planfixcrm-dashboard.genadi-rezni-5591.chatgpt.site/";
const slots = {
  __OS_DASHBOARD_HOURLY__: "hourly-source-data",
  __OS_DASHBOARD_CRM__: "crm-data",
} as const;

// Render a trusted, versioned shell with data only. Published-site scripts must
// never execute with a MAGLARD OS session.
export async function dashboardPage() {
  const token = process.env.DASHBOARD_SOURCE_TOKEN;
  const template = process.env.DASHBOARD_SHELL_GZIP;
  if (!token || !template) throw new Error("Missing dashboard configuration");
  const response = await fetch(source, {
    headers: { "OAI-Sites-Authorization": "Bearer " + token },
    redirect: "error",
    cache: "no-store",
    signal: AbortSignal.timeout(20000),
  });
  if (!response.ok) throw new Error("Dashboard source unavailable");
  const page = await response.text();
  const shell = gunzipSync(Buffer.from(template, "base64")).toString("utf8");
  return shell.replace(/__OS_DASHBOARD_(?:HOURLY|CRM)__/g, (slot) => {
    const id = slots[slot as keyof typeof slots];
    const marker = '<script id="' + id + '" type="application/json">';
    const start = page.indexOf(marker);
    const end = page.indexOf("</script>", start + marker.length);
    if (start < 0 || end < 0 || start !== page.lastIndexOf(marker)) throw new Error("Missing dashboard data");
    const data = JSON.parse(page.slice(start + marker.length, end));
    if (!data || typeof data !== "object") throw new Error("Invalid dashboard data");
    return JSON.stringify(data).replace(/</g, "\\u003c");
  });
}
