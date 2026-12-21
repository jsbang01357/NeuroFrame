import type { Metadata } from 'next';
import './globals.css';
export const metadata: Metadata = { title:'NeuroFrame — 나의 집중 리듬', description:'나에게 맞는 집중 시간을 발견하세요. 수면, 일상의 맥락, 실제 집중 기록으로 배우는 개인 집중 플랫폼.', robots:{index:true,follow:true} };
export default function RootLayout({children}:{children:React.ReactNode}) { return <html lang="ko"><body>{children}</body></html>; }
