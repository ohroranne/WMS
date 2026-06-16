"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

// 관리자 "구매 관리" 하위 탭바. 세 구매 화면(현황·취합·반품) 위에 항상 떠서
// 서로 1클릭 이동하게 한다. 현재 경로를 강조한다(상단 "구매 관리" 그룹과 한 세트).
// 배치(화면 이동)만 담당 — 잔액·정산 로직과 무관.
const TABS = [
  { href: "/admin/purchase-requests", label: "구매 현황" },
  { href: "/admin/purchase-batches", label: "구매 취합" },
  { href: "/admin/purchase-returns", label: "구매 반품" },
] as const;

export function PurchaseAdminNav() {
  const pathname = usePathname();

  return (
    <nav
      aria-label="구매 관리"
      className="border-b border-gray-200 bg-gray-50"
    >
      <div className="mx-auto flex w-full max-w-3xl gap-1 px-5 py-2 text-sm">
        {TABS.map((tab) => {
          const active = pathname === tab.href;
          return (
            <Link
              key={tab.href}
              href={tab.href}
              aria-current={active ? "page" : undefined}
              className={
                active
                  ? "whitespace-nowrap rounded bg-brand-navy px-3 py-1.5 font-semibold text-white"
                  : "whitespace-nowrap rounded px-3 py-1.5 text-gray-600 hover:bg-gray-200"
              }
            >
              {tab.label}
            </Link>
          );
        })}
      </div>
    </nav>
  );
}
