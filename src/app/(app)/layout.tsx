import { AppNav } from '@/components/AppNav';
import { BasketFloat } from '@/components/Basket';
export default function AppLayout({ children }: { children: React.ReactNode }) {
  return (
    <>
      <AppNav />
      <div className="app-main">{children}</div>
      <BasketFloat />
    </>
  );
}
