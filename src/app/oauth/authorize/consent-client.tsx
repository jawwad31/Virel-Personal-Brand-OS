"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { CheckCircle2, Lock, ShieldCheck } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

type WorkspaceOption = {
  id: string;
  name: string;
  role: string;
};

export function OAuthConsentClient({
  signedIn,
  userEmail,
  clientName,
  oauthClientId,
  redirectUri,
  codeChallenge,
  scope,
  state,
  workspaces,
}: {
  signedIn: boolean;
  userEmail: string | null;
  clientName: string;
  oauthClientId: string;
  redirectUri: string;
  codeChallenge: string;
  scope: string;
  state: string;
  workspaces: WorkspaceOption[];
}) {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [selectedWorkspaceId, setSelectedWorkspaceId] = useState(
    workspaces[0]?.id ?? "",
  );
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSignIn(e: React.FormEvent) {
    e.preventDefault();
    setPending(true);
    setError(null);
    try {
      const res = await fetch("/api/oauth/authorize", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "signin",
          email: email.trim(),
          password,
        }),
      });
      const json = (await res.json().catch(() => null)) as {
        ok?: boolean;
        message?: string;
      } | null;
      if (!res.ok || !json?.ok) {
        setError(json?.message ?? "Invalid email or password.");
        return;
      }
      router.refresh();
    } catch {
      setError("Could not sign in. Please try again.");
    } finally {
      setPending(false);
    }
  }

  async function handleDecision(decision: "allow" | "deny") {
    setPending(true);
    setError(null);
    try {
      const res = await fetch("/api/oauth/authorize", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          decision,
          oauthClientId,
          workspaceClientId:
            decision === "allow" ? selectedWorkspaceId : undefined,
          redirectUri,
          codeChallenge,
          scope,
          state: state || undefined,
        }),
      });
      const json = (await res.json().catch(() => null)) as {
        ok?: boolean;
        redirectUrl?: string;
        message?: string;
      } | null;

      if (!res.ok || !json?.ok || !json.redirectUrl) {
        setError(json?.message ?? "Could not complete authorization.");
        return;
      }

      window.location.href = json.redirectUrl;
    } catch {
      setError("Network error while completing authorization.");
    } finally {
      setPending(false);
    }
  }

  if (!signedIn) {
    return (
      <form onSubmit={handleSignIn} className="flex flex-col gap-4">
        <div className="rounded-control border border-border-grey bg-soft-white p-3.5 text-small text-muted-foreground">
          Sign in to your Virel account to authorize{" "}
          <strong className="font-medium text-near-black">{clientName}</strong>.
        </div>

        <label className="flex flex-col gap-1.5 text-small font-medium text-near-black">
          Email
          <Input
            type="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="you@company.com"
          />
        </label>

        <label className="flex flex-col gap-1.5 text-small font-medium text-near-black">
          Password
          <Input
            type="password"
            required
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
        </label>

        {error ? (
          <p role="alert" className="text-small text-danger-strong">
            {error}
          </p>
        ) : null}

        <Button type="submit" variant="brand" disabled={pending}>
          <Lock className="h-4 w-4" aria-hidden="true" />
          {pending ? "Signing in…" : "Sign in & continue"}
        </Button>
      </form>
    );
  }

  return (
    <div className="flex flex-col gap-5">
      <div className="rounded-control border border-brand-purple/25 bg-brand-purple/5 p-4">
        <div className="flex items-start gap-2.5">
          <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-brand-purple" />
          <div className="text-small">
            <p className="font-semibold text-near-black">
              {clientName} wants to connect to Virel MCP Server
            </p>
            <p className="mt-1 text-muted-foreground">
              Signed in as{" "}
              <span className="font-medium text-near-black">{userEmail}</span>.
            </p>
          </div>
        </div>
      </div>

      <ul className="flex flex-col gap-2 text-small text-muted-foreground">
        <li className="flex items-start gap-2">
          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-success-strong" />
          <span>Read your Brand &amp; Profile setup, Profile Docs, Content Bank, Calendar, and Posts</span>
        </li>
        <li className="flex items-start gap-2">
          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-success-strong" />
          <span>Save entries to Content Bank, generate monthly plans, draft &amp; edit LinkedIn posts, and schedule slots</span>
        </li>
        <li className="flex items-start gap-2">
          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-success-strong" />
          <span>Cannot hard-delete your workspace or bypass your role permissions</span>
        </li>
      </ul>

      {workspaces.length === 0 ? (
        <p className="rounded-control border border-danger/30 bg-danger/10 p-3 text-small text-danger-strong">
          Your account has no active Virel workspaces to connect.
        </p>
      ) : (
        <label className="flex flex-col gap-1.5 text-small font-medium text-near-black">
          Default workspace (you can also switch between all your workspaces in ChatGPT)
          <select
            value={selectedWorkspaceId}
            onChange={(e) => setSelectedWorkspaceId(e.target.value)}
            className="h-10 w-full rounded-control border border-border-grey bg-white px-3 text-body text-near-black focus:border-brand-purple focus:outline-none"
          >
            {workspaces.map((ws) => (
              <option key={ws.id} value={ws.id}>
                {ws.name} ({ws.role === "client_admin" ? "Admin" : "Member"})
              </option>
            ))}
          </select>
        </label>
      )}

      {error ? (
        <p role="alert" className="text-small text-danger-strong">
          {error}
        </p>
      ) : null}

      <div className="flex items-center justify-end gap-3 border-t border-border-grey pt-4">
        <Button
          type="button"
          variant="outline"
          disabled={pending}
          onClick={() => handleDecision("deny")}
        >
          Deny
        </Button>
        <Button
          type="button"
          variant="brand"
          disabled={pending || workspaces.length === 0 || !selectedWorkspaceId}
          onClick={() => handleDecision("allow")}
        >
          {pending ? "Connecting…" : "Allow access"}
        </Button>
      </div>
    </div>
  );
}
