import Image from "next/image";
import { cn } from "@/lib/utils";

export function Brand({
  className,
  priority = false,
}: {
  className?: string;
  priority?: boolean;
}) {
  return (
    <Image
      className={cn("object-contain", className)}
      src="/marca/gran-sul.png"
      alt="Gran Sul Imóveis"
      width={500}
      height={500}
      unoptimized
      preload={priority}
    />
  );
}
