import type { Metadata, Viewport } from "next";
import "../../css/styles.css";
import "../../css/workbench.css";

export const metadata: Metadata = {
  title: "SilentOrchestra 2.0",
  description: "SilentOrchestra 2.0 — 개인의 몸짓 언어를 학습하는 Spatial AI Agent",
  icons: { icon: "/assets/favicon.ico" },
};
export const viewport: Viewport = { viewportFit: "cover" };

export default function Layout({ children }: { children: React.ReactNode }) {
  return <html lang="ko"><body>{children}</body></html>;
}
