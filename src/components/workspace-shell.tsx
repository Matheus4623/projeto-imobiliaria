"use client";

import {
  ArrowDownLeft,
  ArrowLeftRight,
  ArrowUpRight,
  ChartNoAxesCombined,
  ChevronRight,
  Clock3,
  ClipboardList,
  FileBarChart2,
  FileCheck2,
  Handshake,
  House,
  LayoutGrid,
  LogOut,
  Menu,
  PanelLeftClose,
  PanelLeftOpen,
  Settings,
  UserRound,
  Users,
  WalletCards,
  X,
  type LucideIcon,
} from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useRef, useState, type ReactNode } from "react";
import { Brand } from "@/components/brand";
import { ThemeToggle } from "@/components/theme";
import { Button } from "@/components/ui/button";
import { signOut } from "@/features/auth/actions";
import { roleLabels, type WorkspaceRole } from "@/features/auth/permissions";

const groups: {
  label: string;
  entries: { label: string; icon: LucideIcon; href?: string }[];
}[] = [
  {
    label: "Visão geral",
    entries: [
      { label: "Dashboard", icon: LayoutGrid, href: "/dashboard" },
      { label: "Resumo", icon: FileBarChart2, href: "/financeiro/resumo" },
    ],
  },
  {
    label: "Entradas",
    entries: [
      {
        label: "Entradas gerais",
        icon: ArrowDownLeft,
        href: "/financeiro/entradas",
      },
      { label: "Aluguéis", icon: House, href: "/financeiro/alugueis" },
      { label: "Acordos", icon: ClipboardList, href: "/financeiro/acordos" },
      {
        label: "Primeiro aluguel",
        icon: House,
        href: "/financeiro/primeiro-aluguel",
      },
      {
        label: "Aluguéis antecipados",
        icon: Clock3,
        href: "/financeiro/alugueis-antecipados",
      },
      { label: "Boletos", icon: ClipboardList, href: "/financeiro/boletos" },
    ],
  },
  {
    label: "Saídas",
    entries: [
      {
        label: "Saídas gerais",
        icon: ArrowUpRight,
        href: "/financeiro/saidas",
      },
      {
        label: "Contas a pagar",
        icon: WalletCards,
        href: "/financeiro/contas-a-pagar",
      },
      {
        label: "Taxas bancárias",
        icon: WalletCards,
        href: "/financeiro/taxas-bancarias",
      },
      {
        label: "Guias jurídicas",
        icon: FileCheck2,
        href: "/financeiro/guias-juridicas",
      },
      { label: "Repasses", icon: ArrowLeftRight, href: "/financeiro/repasses" },
      {
        label: "Corretagens",
        icon: Handshake,
        href: "/financeiro/corretagens",
      },
    ],
  },
  {
    label: "Cadastros",
    entries: [
      {
        label: "Proprietários",
        icon: UserRound,
        href: "/cadastros/proprietarios",
      },
      { label: "Inquilinos", icon: Users, href: "/cadastros/inquilinos" },
      { label: "Imóveis", icon: House, href: "/cadastros/imoveis" },
      {
        label: "Corretores e parceiros",
        icon: Handshake,
        href: "/cadastros/parceiros",
      },
    ],
  },
  {
    label: "Gerenciamento",
    entries: [
      { label: "Relatórios", icon: FileBarChart2 },
      { label: "Fechamento mensal", icon: FileCheck2 },
      { label: "Configurações", icon: Settings, href: "/configuracoes" },
    ],
  },
];

function Navigation({
  path,
  onNavigate,
}: {
  path: string;
  onNavigate?: () => void;
}) {
  return (
    <nav className="side-nav" aria-label="Menu principal">
      {groups.map(({ label, entries }) => (
        <section className="nav-group" key={label} aria-label={label}>
          <h2 className="nav-label">
            <span>{label}</span>
          </h2>
          {entries.map(({ label, icon: Icon, href }) =>
            href ? (
              <Link
                key={label}
                href={href}
                className="nav-entry"
                aria-current={
                  path === href || path.startsWith(href + "/")
                    ? "page"
                    : undefined
                }
                title={label}
                onClick={onNavigate}
              >
                <Icon size={17} aria-hidden="true" />
                <span>{label}</span>
              </Link>
            ) : (
              <span
                key={label}
                className="nav-entry nav-unavailable"
                title={label + " · Disponível em fase futura"}
              >
                <Icon size={17} aria-hidden="true" />
                <span>{label}</span>
                <span className="sr-only">, disponível em fase futura</span>
              </span>
            ),
          )}
        </section>
      ))}
    </nav>
  );
}

function AccountNavigation({
  path,
  onNavigate,
}: {
  path: string;
  onNavigate?: () => void;
}) {
  return (
    <nav className="side-account" aria-label="Conta">
      <Link
        href="/perfil"
        title="Meu perfil"
        className="nav-entry"
        onClick={onNavigate}
        aria-current={path === "/perfil" ? "page" : undefined}
      >
        <UserRound size={17} aria-hidden="true" />
        <span>Meu perfil</span>
      </Link>
      <form action={signOut}>
        <button className="nav-entry" title="Sair" type="submit">
          <LogOut size={17} aria-hidden="true" />
          <span>Sair</span>
        </button>
      </form>
    </nav>
  );
}

export function WorkspaceShell({
  organization,
  email,
  role,
  children,
}: {
  organization: string;
  email: string;
  role: WorkspaceRole;
  children: ReactNode;
}) {
  const [collapsed, setCollapsed] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);
  const path = usePathname();
  const section =
    path === "/perfil"
      ? "Meu perfil"
      : (groups
          .flatMap((group) => group.entries)
          .find(
            ({ href }) =>
              href && (path === href || path.startsWith(href + "/")),
          )?.label ??
        (path === "/cadastros/contratos" ||
        path.startsWith("/cadastros/contratos/")
          ? "Contratos"
          : path.startsWith("/financeiro/")
            ? "Lançamento"
            : "Dashboard"));
  const closeMenu = () => dialog.current?.close();

  return (
    <div className={"workspace" + (collapsed ? " sidebar-collapsed" : "")}>
      <a className="skip-link" href="#conteudo">
        Pular para o conteúdo
      </a>
      <aside className="sidebar">
        <div className="sidebar-brand">
          <Link href="/dashboard" aria-label="Gran Sul Imóveis — dashboard">
            <Brand className="sidebar-logo" />
          </Link>
          <button
            className="sidebar-toggle"
            type="button"
            aria-label={
              collapsed ? "Expandir menu lateral" : "Recolher menu lateral"
            }
            aria-expanded={!collapsed}
            onClick={() => setCollapsed(!collapsed)}
          >
            {collapsed ? (
              <PanelLeftOpen size={17} aria-hidden="true" />
            ) : (
              <PanelLeftClose size={17} aria-hidden="true" />
            )}
          </button>
        </div>
        <Navigation path={path} />
        <AccountNavigation path={path} />
      </aside>

      <dialog
        ref={dialog}
        className="mobile-dialog"
        aria-label="Menu principal"
        onClick={(event) => {
          if (event.target === event.currentTarget) closeMenu();
        }}
      >
        <div className="mobile-dialog-inner">
          <div className="sidebar-brand">
            <Link
              href="/dashboard"
              aria-label="Gran Sul Imóveis — dashboard"
              onClick={closeMenu}
            >
              <Brand className="sidebar-logo" />
            </Link>
            <button
              className="sidebar-toggle"
              type="button"
              aria-label="Fechar menu"
              onClick={closeMenu}
            >
              <X size={20} aria-hidden="true" />
            </button>
          </div>
          <Navigation path={path} onNavigate={closeMenu} />
          <AccountNavigation path={path} onNavigate={closeMenu} />
        </div>
      </dialog>

      <div className="workspace-body">
        <header className="workspace-header">
          <div className="workspace-breadcrumb">
            <Button
              className="mobile-menu"
              variant="ghost"
              size="icon"
              aria-label="Abrir menu principal"
              onClick={() => dialog.current?.showModal()}
            >
              <Menu aria-hidden="true" />
            </Button>
            <ChartNoAxesCombined
              size={16}
              className="breadcrumb-icon"
              aria-hidden="true"
            />
            <span className="breadcrumb-org">{organization}</span>
            <ChevronRight
              size={14}
              className="breadcrumb-icon"
              aria-hidden="true"
            />
            <span aria-current="page">{section}</span>
          </div>
          <div className="workspace-account">
            <ThemeToggle />
            <Link href="/perfil" className="account-link" title="Meu perfil">
              <span className="account-avatar" aria-hidden="true">
                {email?.slice(0, 2).toUpperCase() || (
                  <ClipboardList size={17} />
                )}
              </span>
              <span className="account-text">
                <strong>{email || "Minha conta"}</strong>
                <small>{roleLabels[role]}</small>
              </span>
            </Link>
          </div>
        </header>
        <main className="workspace-main" id="conteudo" tabIndex={-1}>
          {children}
        </main>
      </div>
    </div>
  );
}
