'use client';

import type { ReactNode } from 'react';
import { AlertTriangle } from 'lucide-react';
import { Card } from '@/design-system/ComponentsTailwind';
import type {
  CompletaPlusCadinScrResult,
  CompletaPlusCnpjResult,
  CompletaPlusCpfResult,
  QueryStrategyProps,
} from '@/types/query-strategies';
import { CadinRealtimeStrategy } from './CadinRealtimeStrategy';
import { CompletaPlusCnpjStrategy } from './CompletaPlusCnpjStrategy';
import { CompletaPlusCpfStrategy } from './CompletaPlusCpfStrategy';
import { ScrBacenStrategy } from './ScrBacenStrategy';

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="space-y-4">
      <h2 className="text-lg font-semibold text-gray-900 dark:text-white">{title}</h2>
      {children}
    </section>
  );
}

function UnavailableNotice() {
  return (
    <Card className="p-6 bg-white dark:bg-gray-900 border border-gray-100 dark:border-gray-800">
      <div className="flex items-center gap-3 text-amber-700 dark:text-amber-400">
        <AlertTriangle className="w-5 h-5 shrink-0" />
        <p className="text-sm">
          Esta consulta não pôde ser concluída agora e não consta neste resultado.
        </p>
      </div>
    </Card>
  );
}

// Reaproveita os renderers das consultas avulsas. O botão de PDF aparece uma
// única vez (no primeiro bloco disponível): o PDF é do resultado inteiro.
export function CompletaPlusCadinScrStrategy({
  data,
  queryId,
}: QueryStrategyProps<CompletaPlusCadinScrResult>) {
  if (!data) return null;

  const completaPlus = data.completaPlusUnavailable ? undefined : data.completaPlus;
  const cadinRealtime = data.cadinRealtimeUnavailable ? undefined : data.cadinRealtime;
  const isCompany = Boolean((completaPlus as CompletaPlusCnpjResult | undefined)?.company);
  const pdfOwner = completaPlus ? 'completaPlus' : cadinRealtime ? 'cadinRealtime' : 'scr';
  const pdfFor = (block: string) => (block === pdfOwner ? queryId : undefined);
  const withoutPdf = <T extends { pdf?: string }>(value: T, block: string): T =>
    block === pdfOwner ? value : { ...value, pdf: undefined };

  return (
    <div className="space-y-10 animate-in fade-in duration-500">
      <Section title="Completa Plus + Base 3 + Ações 24H">
        {completaPlus ? (
          isCompany ? (
            <CompletaPlusCnpjStrategy
              data={withoutPdf(completaPlus as CompletaPlusCnpjResult, 'completaPlus')}
              queryId={pdfFor('completaPlus')}
            />
          ) : (
            <CompletaPlusCpfStrategy
              data={withoutPdf(completaPlus as CompletaPlusCpfResult, 'completaPlus')}
              queryId={pdfFor('completaPlus')}
            />
          )
        ) : (
          <UnavailableNotice />
        )}
      </Section>

      <Section title="CADIN Realtime">
        {cadinRealtime ? (
          <CadinRealtimeStrategy
            data={withoutPdf(cadinRealtime, 'cadinRealtime')}
            queryId={pdfFor('cadinRealtime')}
          />
        ) : (
          <UnavailableNotice />
        )}
      </Section>

      <Section title="SCR Bacen">
        <ScrBacenStrategy data={withoutPdf(data, 'scr')} queryId={pdfFor('scr')} />
      </Section>
    </div>
  );
}
