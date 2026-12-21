'use client';

import React, { useState } from 'react';
import { ShieldAlert, ShieldCheck } from 'lucide-react';
import { AppShell } from '@/components/AppShell';
import { AdminAuditTab } from '@/components/admin/AdminAuditTab';
import { AdminDatabaseTab } from '@/components/admin/AdminDatabaseTab';
import { AdminOpsTab } from '@/components/admin/AdminOpsTab';
import { AdminUsersTab } from '@/components/admin/AdminUsersTab';
import { useAuth } from '@/contexts/AuthContext';
import { ADMIN_TABS, AdminTabId } from '@/lib/admin-utils';

export default function AdminPage() {
  const { user } = useAuth();
  const [activeTab, setActiveTab] = useState<AdminTabId>('auditoria');

  const isGestor = Boolean(user?.perfil === 'ADMIN' && user?.isGestor);

  return (
    <AppShell requiredRole="ADMIN">
      {!isGestor ? (
        <div className="flex flex-col items-center justify-center rounded-xl border border-[#25272B] bg-[#18191B] p-10 text-center">
          <ShieldAlert className="mb-3 h-8 w-8 text-amber-400" />
          <h1 className="text-base font-semibold text-[#F1F2F4]">Acesso restrito a gestores</h1>
          <p className="mt-1 text-xs text-[#9CA1AA]">
            Apenas administradores com perfil Gestor podem acessar auditoria, banco e operações.
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h1 className="flex items-center gap-2 text-xl font-semibold tracking-tight text-[#F1F2F4]">
                <ShieldCheck className="h-5 w-5 text-[#5EA89E]" />
                Administração &amp; Governança
              </h1>
              <p className="text-xs text-[#8E939E]">
                Auditoria por usuário, presença online, manutenção segura do banco e operações.
              </p>
            </div>
          </div>

          <div
            role="tablist"
            aria-label="Seções do painel administrativo"
            className="flex flex-wrap gap-1.5 rounded-xl border border-[#25272B] bg-[#18191B] p-1.5"
          >
            {ADMIN_TABS.map((tab) => (
              <button
                key={tab.id}
                role="tab"
                type="button"
                aria-selected={activeTab === tab.id}
                onClick={() => setActiveTab(tab.id)}
                className={`rounded-lg px-3.5 py-2 text-xs font-medium transition ${
                  activeTab === tab.id
                    ? 'bg-[#2A6F68] text-white shadow-sm'
                    : 'text-[#9CA1AA] hover:bg-[#23252A] hover:text-[#E6E7EA]'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <div>
            {activeTab === 'auditoria' && <AdminAuditTab />}
            {activeTab === 'banco' && <AdminDatabaseTab />}
            {activeTab === 'usuarios' && <AdminUsersTab />}
            {activeTab === 'operacoes' && <AdminOpsTab />}
          </div>
        </div>
      )}
    </AppShell>
  );
}
