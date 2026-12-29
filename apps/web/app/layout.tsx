import {connection} from "next/server";
import "./style.css";

export const metadata = { title: "Dropkey · Plan a drop", icons: { icon: "/brand/favicon-32x32.png" } };

// Each page view needs its own script nonce, so pages are rendered per request. See middleware.ts.
export default async function Layout({ children }: { children: React.ReactNode }) {
  await connection();
  return <html lang="en"><body>{children}</body></html>;
}
