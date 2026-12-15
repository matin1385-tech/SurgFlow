import type { ReactNode } from "react";

export const metadata = {
  title: "SurgFlow API Gateway",
  description: "Backend-for-Frontend API for Dynamic OR Scheduling & Optimization",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
