import { ChevronRight } from "lucide-react";
import { Fragment } from "react";
import { cn } from "@/lib/utils";

export interface BreadcrumbItem {
  label: string;
  href?: string;
}

export function Breadcrumbs({ items }: { items: BreadcrumbItem[] }) {
  return (
    <nav style={{scrollbarWidth: "none"}} className="flex items-center gap-1.5 overflow-x-auto scrollbar-none whitespace-nowrap text-sm text-muted-foreground">
      {items.map((item, index) => {
        const isLast = index === items.length - 1;
        return (
          <Fragment key={index}>
            {index > 0 && <ChevronRight className="h-3.5 w-3.5 shrink-0" />}
            {item.href && !isLast ? (
              <a href={item.href} className="hover:text-foreground shrink-0">
                {item.label}
              </a>
            ) : (
              <span className={cn("shrink-0", isLast && "text-foreground font-medium")}>
                {item.label}
              </span>
            )}
          </Fragment>
        );
      })}
    </nav>
  );
}
