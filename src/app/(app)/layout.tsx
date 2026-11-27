import { AppNav } from '@/components/AppNav';
export default function AppLayout({ children }: { children: React.ReactNode }) {
  return (
    <>
      <AppNav />
      <div className="app-main">{children}</div>
    </>
  );
}
