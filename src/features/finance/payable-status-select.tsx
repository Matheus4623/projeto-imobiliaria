"use client";

import { useRouter } from "next/navigation";

type StatusOption = { label: string; value: string; href: string };

export function PayableStatusSelect({
  status,
  options,
  currentLabel,
}: {
  status: string;
  options: StatusOption[];
  currentLabel?: string;
}) {
  const router = useRouter();
  return (
    <div className="finance-field w-44 max-w-full">
      <label htmlFor="payables-status">Situação</label>
      <select
        id="payables-status"
        className="finance-select"
        value={status}
        onChange={(event) => {
          const option = options.find(
            (item) => item.value === event.target.value,
          );
          if (option) router.push(option.href);
        }}
      >
        {!options.some((option) => option.value === status) && (
          <option value={status}>{currentLabel ?? "Situação atual"}</option>
        )}
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
    </div>
  );
}
