"use client";

import { useState } from "react";
import { Field, FinanceSelect } from "./forms";

type Option = { id: string; name: string };

export function CategoryBrokerFilter({
  categories,
  selected,
  brokerCategory,
  brokers,
  selectedBroker,
}: {
  categories: Option[];
  selected: string;
  brokerCategory?: string;
  brokers: Option[];
  selectedBroker: string;
}) {
  const [category, setCategory] = useState(selected);
  return (
    <div className="grid gap-2">
      <Field label="Categoria" controlId="finance-category">
        <FinanceSelect
          id="finance-category"
          name="categoria"
          value={category}
          onChange={(event) => setCategory(event.target.value)}
        >
          <option value="">Todas</option>
          {categories.map((item) => (
            <option key={item.id} value={item.id}>
              {item.name}
            </option>
          ))}
        </FinanceSelect>
      </Field>
      {brokerCategory && category === brokerCategory && (
        <Field label="Corretor" controlId="finance-broker">
          <FinanceSelect
            id="finance-broker"
            name="corretor"
            defaultValue={selectedBroker}
          >
            <option value="">Todos os corretores</option>
            {brokers.map((broker) => (
              <option key={broker.id} value={broker.id}>
                {broker.name}
              </option>
            ))}
          </FinanceSelect>
        </Field>
      )}
    </div>
  );
}
