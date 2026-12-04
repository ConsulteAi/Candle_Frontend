'use client';

import type {
  CompletaPlusCnpjResult,
  CompletaPlusCpfResult,
  QueryStrategyProps,
} from '@/types/query-strategies';
import { CompletaPlusCnpjStrategy } from './CompletaPlusCnpjStrategy';
import { CompletaPlusCpfStrategy } from './CompletaPlusCpfStrategy';

// Código único PF/PJ: o resultado é o mesmo do CPF ou do CNPJ, conforme o documento.
type CompletaPlusResult = CompletaPlusCpfResult | CompletaPlusCnpjResult;

export function CompletaPlusStrategy({
  data,
  queryId,
}: QueryStrategyProps<CompletaPlusResult>) {
  if (!data) return null;

  if ('company' in data && data.company) {
    return <CompletaPlusCnpjStrategy data={data} queryId={queryId} />;
  }

  return (
    <CompletaPlusCpfStrategy
      data={data as CompletaPlusCpfResult}
      queryId={queryId}
    />
  );
}
