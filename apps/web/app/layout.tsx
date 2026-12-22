import "./style.css";

export const metadata = { title: "Dropkey · Plan a drop", icons: { icon: "/brand/favicon-32x32.png" } };

export default function Layout({ children }: { children: React.ReactNode }) {
  return <html lang="en"><body>{children}</body></html>;
}
