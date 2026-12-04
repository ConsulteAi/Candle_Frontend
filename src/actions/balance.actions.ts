'use server';

/**
 * Balance Server Actions
 * Actions para consulta de saldo
 */

import { BalanceService } from '@/services/balance.service';
import type { BalanceResponse } from '@/types';

const SESSION_EXPIRED_MESSAGE = 'Sua sessão expirou. Entre novamente para continuar.';

export interface ActionState<T = unknown> {
  success: boolean;
  data?: T;
  error?: string;
  sessionExpired?: boolean;
}

/**
 * Action para buscar saldo do usuário
 */
export async function getBalanceAction(): Promise<ActionState<BalanceResponse> & { statusCode?: number }> {
  try {
    const data = await BalanceService.getBalance();
    return { success: true, data };
  } catch (error: any) {
    // 401 aqui significa que o refresh também falhou: a sessão acabou.
    if (error.response?.status === 401) {
      return {
        success: false,
        sessionExpired: true,
        error: SESSION_EXPIRED_MESSAGE,
        statusCode: 401,
      };
    }

    return {
      success: false,
      error: error.response?.data?.message || 'Erro ao buscar saldo',
      statusCode: error.response?.status || 500
    };
  }
}
