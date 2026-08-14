import "./globals.css";

export const metadata = {
  title: "PaperTogether",
  description: "Collaborative PDF reading and discussion"
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="ko">
      <body>{children}</body>
    </html>
  );
}
