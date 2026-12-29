import type { AllConfiguration } from "@dataspecer/specification";
import { useQuery } from "@tanstack/react-query";
import { createContext, createElement, useEffect, type ReactNode } from "react";
import { toast } from "sonner";

type InstanceConfiguration = {
  defaultConfiguration: AllConfiguration;
  predefinedConfiguration: AllConfiguration;
};

export const InstanceConfigurationContext = createContext<InstanceConfiguration | null>(null);

export function InstanceConfigurationProvider({ children }: { children: ReactNode }) {
  const { data, error } = useQuery<InstanceConfiguration>({
    queryKey: ["instance-configuration"],
    staleTime: Infinity,
    queryFn: async () => {
      const response = await fetch(import.meta.env.VITE_BACKEND + "/configuration");
      if (!response.ok) throw new Error(`Failed to load instance configuration: ${response.status}`);
      return response.json();
    },
  });

  useEffect(() => {
    if (error) toast.error(error.message);
  }, [error]);

  return createElement(InstanceConfigurationContext.Provider, { value: data ?? null }, children);
}
