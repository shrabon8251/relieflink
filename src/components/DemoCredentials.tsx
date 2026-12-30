import { DEMO_ACCOUNTS } from '../lib/demoData';

export default function DemoCredentials({
  onFill,
}: {
  onFill: (email: string, password: string) => void;
}) {
  return (
    <div className="rounded-xl border border-amber-200 bg-amber-50 p-4">
      <p className="text-sm font-bold text-amber-900">Demo accounts — click to fill</p>
      <p className="mt-0.5 text-xs text-amber-800">
        Demo-only accounts, public by design. Each role sees a different view.
      </p>
      <div className="mt-3 space-y-2">
        {DEMO_ACCOUNTS.map((account) => (
          <button
            key={account.email}
            type="button"
            onClick={() => onFill(account.email, account.password)}
            className="flex w-full items-center justify-between rounded-lg border border-amber-200 bg-white px-3 py-2 text-left text-sm hover:bg-amber-100"
          >
            <span>
              <span className="font-semibold capitalize text-stone-900">{account.profile.role}</span>
              <span className="block text-xs text-stone-500">{account.email}</span>
            </span>
            <span className="text-xs font-semibold text-emerald-700">Fill →</span>
          </button>
        ))}
      </div>
    </div>
  );
}
