import type { Metadata } from 'next'
import './globals.css'

export const metadata: Metadata = {
  title: 'Tarnfield · Underwriting desk',
  description:
    'Trace commercial insurance submissions from the broker’s email to a human underwriting decision. A fictional working demo.',
  icons: { icon: '/favicon.svg', shortcut: '/favicon.svg' },
  robots: { index: false, follow: false },
}
export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  )
}
