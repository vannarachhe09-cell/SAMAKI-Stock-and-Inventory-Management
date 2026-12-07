import { useEffect, useState, type FormEvent } from 'react';
import {
  ArrowRight,
  BarChart3,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  RefreshCw,
  ShieldCheck,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';

export function SignInScreen() {
  const {
    authStatus,
    loginWithPasscode,
    setupWorkspaceAdmin,
    signingIn,
    authError,
    clearAuthError,
  } = useAuth();

  const isFirstRunSetup = authStatus?.mode === 'setup';
  const [email, setEmail] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [passcode, setPasscode] = useState('');
  const [confirmPasscode, setConfirmPasscode] = useState('');
  const [showPasscode, setShowPasscode] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);

  useEffect(() => {
    if (authStatus?.emailHint && !email) {
      setEmail(authStatus.emailHint);
    }
  }, [authStatus?.emailHint, email]);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setLocalError(null);
    clearAuthError();

    if (isFirstRunSetup) {
      if (passcode.trim().length < 8) {
        setLocalError('Password must be at least 8 characters long.');
        return;
      }
      if (passcode !== confirmPasscode) {
        setLocalError('Passwords do not match.');
        return;
      }
      await setupWorkspaceAdmin({
        email: email.trim() || undefined,
        displayName: displayName.trim() || undefined,
        password: passcode,
      });
      return;
    }

    if (!passcode.trim()) {
      setLocalError('Please enter your workspace password or passcode.');
      return;
    }
    await loginWithPasscode(passcode, email.trim() || undefined);
  };

  const displayedError = localError || authError;

  return (
    <div className="min-h-screen bg-[#eef4f7] flex flex-col lg:flex-row">
      {/* Left deep teal panel */}
      <div className="lg:w-[44%] bg-[#16424d] text-white p-8 sm:p-12 lg:p-14 flex flex-col justify-between">
        <div>
          <div className="flex items-center gap-3.5">
            <img
              src="/assets/aistudio/IMG_8374_84c49f52.JPG"
              alt="SAMAKI Medical Lab Stock and Inventory Management Logo"
              className="w-12 h-12 rounded-xl bg-white object-contain p-1 shrink-0 shadow-sm"
            />
            <span className="text-xl font-bold tracking-tight leading-tight">
              SAMAKI Medical Lab
              <span className="block text-sm font-semibold text-slate-200/90 mt-0.5">
                Stock and Inventory Management
              </span>
            </span>
          </div>

          <h1 className="mt-10 text-3xl sm:text-4xl font-bold leading-tight tracking-tight [text-wrap:balance]">
            Precision inventory control for growing teams.
          </h1>
          <p className="mt-4 text-slate-200/90 text-base leading-relaxed max-w-md">
            Track SKU balances, record verified stock movements, process sales and purchase orders, and export audit-ready valuation reports in your private workspace.
          </p>
        </div>

        <div className="mt-10 grid grid-cols-1 gap-4 pt-8 border-t border-white/15">
          <div className="flex items-start gap-3">
            <ShieldCheck className="w-5 h-5 text-[#7de2d8] shrink-0 mt-0.5" />
            <div>
              <p className="text-sm font-semibold">Transactional Stock Protection</p>
              <p className="text-xs text-slate-200/80 mt-0.5">
                Every Stock In, Stock Out, and order fulfillment updates balances atomically and prevents negative stock.
              </p>
            </div>
          </div>
          <div className="flex items-start gap-3">
            <BarChart3 className="w-5 h-5 text-[#7de2d8] shrink-0 mt-0.5" />
            <div>
              <p className="text-sm font-semibold">Real-Time Alerts & PDF Reporting</p>
              <p className="text-xs text-slate-200/80 mt-0.5">
                Monitor low-stock thresholds, reverse mistaken entries cleanly, and export date-filtered history.
              </p>
            </div>
          </div>
        </div>
      </div>

      {/* Right sign-in card */}
      <div className="flex-1 flex items-center justify-center p-6 sm:p-12">
        <div className="w-full max-w-md bg-white rounded-2xl border border-[#dce6ec] shadow-sm p-8 sm:p-10">
          <div className="inline-flex items-center gap-2 text-xs font-semibold text-[#16424d] bg-[#eef6f8] px-3 py-1 rounded-lg mb-4">
            <KeyRound className="w-3.5 h-3.5" />
            <span>
              {isFirstRunSetup ? 'First-Run Workspace Setup' : 'Workspace Access'}
            </span>
          </div>

          <h2 className="text-2xl font-bold text-[#0f2537] tracking-tight">
            {isFirstRunSetup
              ? 'Create your workspace password'
              : 'Sign in to your workspace'}
          </h2>
          <p className="mt-2 text-sm text-slate-600 leading-relaxed">
            {isFirstRunSetup
              ? 'Set an administrator password to protect your SAMAKI Medical Lab Stock and Inventory Management workspace.'
              : 'Enter your workspace password or passcode to access SAMAKI Medical Lab Stock and Inventory Management.'}
          </p>

          {displayedError && (
            <div
              role="alert"
              className="mt-5 rounded-xl bg-[#FEF3F2] border border-[#FECDCA] px-4 py-3 text-sm text-[#B42318]"
            >
              {displayedError}
            </div>
          )}

          <form onSubmit={handleSubmit} className="mt-6 space-y-4">
            {isFirstRunSetup && (
              <>
                <div>
                  <label
                    htmlFor="workspace-email"
                    className="block text-xs font-semibold text-slate-700 mb-1.5"
                  >
                    Admin Email
                  </label>
                  <input
                    id="workspace-email"
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="name@example.com"
                    className="w-full rounded-xl border border-[#cfdce4] px-3.5 py-2.5 text-sm text-[#0f2537] focus:outline-none focus:ring-2 focus:ring-[#168d86]/30 focus:border-[#168d86]"
                    required
                  />
                </div>
                <div>
                  <label
                    htmlFor="workspace-name"
                    className="block text-xs font-semibold text-slate-700 mb-1.5"
                  >
                    Display Name (optional)
                  </label>
                  <input
                    id="workspace-name"
                    type="text"
                    value={displayName}
                    onChange={(e) => setDisplayName(e.target.value)}
                    placeholder="Lab Administrator"
                    className="w-full rounded-xl border border-[#cfdce4] px-3.5 py-2.5 text-sm text-[#0f2537] focus:outline-none focus:ring-2 focus:ring-[#168d86]/30 focus:border-[#168d86]"
                  />
                </div>
              </>
            )}

            {!isFirstRunSetup && authStatus?.emailHint && (
              <div className="rounded-xl bg-[#f5f9fb] border border-[#dce6ec] px-3.5 py-2.5 text-xs text-slate-600">
                Workspace:{' '}
                <span className="font-semibold text-[#0f2537]">
                  {authStatus.emailHint}
                </span>
              </div>
            )}

            <div>
              <label
                htmlFor="workspace-passcode"
                className="block text-xs font-semibold text-slate-700 mb-1.5"
              >
                {isFirstRunSetup ? 'Password (min. 8 characters)' : 'Password / Passcode'}
              </label>
              <div className="relative">
                <Lock className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  id="workspace-passcode"
                  type={showPasscode ? 'text' : 'password'}
                  value={passcode}
                  onChange={(e) => setPasscode(e.target.value)}
                  placeholder={
                    isFirstRunSetup
                      ? 'Choose a strong password'
                      : 'Enter workspace password or passcode'
                  }
                  autoComplete={isFirstRunSetup ? 'new-password' : 'current-password'}
                  className="w-full rounded-xl border border-[#cfdce4] pl-10 pr-10 py-2.5 text-sm text-[#0f2537] focus:outline-none focus:ring-2 focus:ring-[#168d86]/30 focus:border-[#168d86]"
                  required
                />
                <button
                  type="button"
                  onClick={() => setShowPasscode((prev) => !prev)}
                  aria-label={showPasscode ? 'Hide password' : 'Show password'}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
                >
                  {showPasscode ? (
                    <EyeOff className="w-4 h-4" />
                  ) : (
                    <Eye className="w-4 h-4" />
                  )}
                </button>
              </div>
            </div>

            {isFirstRunSetup && (
              <div>
                <label
                  htmlFor="workspace-confirm-passcode"
                  className="block text-xs font-semibold text-slate-700 mb-1.5"
                >
                  Confirm Password
                </label>
                <input
                  id="workspace-confirm-passcode"
                  type={showPasscode ? 'text' : 'password'}
                  value={confirmPasscode}
                  onChange={(e) => setConfirmPasscode(e.target.value)}
                  placeholder="Re-enter your password"
                  autoComplete="new-password"
                  className="w-full rounded-xl border border-[#cfdce4] px-3.5 py-2.5 text-sm text-[#0f2537] focus:outline-none focus:ring-2 focus:ring-[#168d86]/30 focus:border-[#168d86]"
                  required
                />
              </div>
            )}

            <button
              type="submit"
              disabled={signingIn}
              className="mt-2 w-full flex items-center justify-center gap-3 px-5 py-3.5 rounded-xl bg-[#16424d] hover:bg-[#10333c] text-white font-semibold text-sm transition-colors cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#16424d]"
            >
              {signingIn ? (
                <>
                  <RefreshCw className="w-4 h-4 animate-spin" />
                  <span>
                    {isFirstRunSetup ? 'Setting up workspace...' : 'Signing in...'}
                  </span>
                </>
              ) : (
                <>
                  <span>
                    {isFirstRunSetup
                      ? 'Save Password & Enter Workspace'
                      : 'Sign In to Workspace'}
                  </span>
                  <ArrowRight className="w-4 h-4 ml-auto opacity-80" />
                </>
              )}
            </button>
          </form>

          <p className="mt-6 text-xs text-slate-500 leading-relaxed">
            Direct workspace sign-in works across AI Studio, Cloud Run, and Netlify without external domain configuration.
          </p>
        </div>
      </div>
    </div>
  );
}
