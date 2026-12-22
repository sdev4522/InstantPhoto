<?php

namespace App\Http\Controllers\Console;

use App\Http\Controllers\Controller;
use App\Models\AdminActivity;
use App\Models\PrinterReport;
use App\Models\Subscription;
use App\Models\User;
use App\Services\QuotaService;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Inertia\Inertia;
use Inertia\Response;
use Symfony\Component\HttpFoundation\StreamedResponse;

class UserController extends Controller
{
    public function index(Request $request): Response
    {
        $q = trim((string) $request->query('q', ''));
        $status = (string) $request->query('status', '');
        $users = User::query()
            ->with('activeSubscription')
            ->withCount(['printJobs as prints' => fn ($j) => $j->where('status', 'done')])
            ->when($q !== '', fn ($w) => $w->where(fn ($x) => $x->where('mobile', 'like', "%{$q}%")
                ->orWhere('name', 'like', "%{$q}%")->orWhere('shop_name', 'like', "%{$q}%")->orWhere('city', 'like', "%{$q}%")->orWhere('email', 'like', "%{$q}%")
                ->orWhere('referral_code', $q)))
            ->when($status !== '', fn ($w) => $w->where('status', $status), fn ($w) => $w->where('status', '!=', 'deleted'))
            ->when($request->query('sort') === 'prints', fn ($w) => $w->orderByDesc('prints'), fn ($w) => $w->latest('id'))
            ->paginate(25)->withQueryString()
            ->through(fn (User $u) => [
                ...$u->only(['id', 'name', 'shop_name', 'mobile', 'city', 'status']),
                'plan' => $u->currentPlan(),
                'quota' => $u->quotaBalance(),
                'prints' => $u->prints,
                'created_at' => $u->created_at?->toDateString(),
            ]);

        return Inertia::render('Users/Index', ['users' => $users, 'filters' => ['q' => $q, 'status' => $status, 'sort' => (string) $request->query('sort', '')]]);
    }

    public function export(Request $request): StreamedResponse
    {
        AdminActivity::record($request, 'shops.exported');

        return response()->streamDownload(function () {
            $out = fopen('php://output', 'w');
            fputcsv($out, ['id', 'shop', 'name', 'mobile', 'city', 'state', 'plan', 'quota', 'status', 'joined']);
            User::query()->where('status', '!=', 'deleted')->with('activeSubscription')->chunkById(500, function ($users) use ($out) {
                foreach ($users as $u) {
                    fputcsv($out, [$u->id, $u->shop_name, $u->name, $u->mobile, $u->city, $u->state, $u->currentPlan(), $u->quotaBalance(), $u->status, $u->created_at?->toDateString()]);
                }
            });
            fclose($out);
        }, 'shops-'.now()->format('Ymd').'.csv', ['Content-Type' => 'text/csv']);
    }

    public function show(User $user): Response
    {
        $user->load('activeSubscription');

        return Inertia::render('Users/Show', [
            'user' => [
                ...$user->only(['id', 'name', 'shop_name', 'email', 'mobile', 'city', 'state', 'language', 'referral_code', 'status']),
                'plan' => $user->currentPlan(),
                'plan_ends_at' => $user->activeSubscription?->ends_at?->toDateString(),
                'quota' => $user->quotaBalance(),
                'created_at' => $user->created_at?->toDateTimeString(),
            ],
            'devices' => $user->devices()->latest()->get(['platform', 'app_version', 'updated_at']),
            'printers' => PrinterReport::query()->where('user_id', $user->id)->latest('updated_at')->get(['profile_id', 'route', 'printer_model', 'paper', 'scale_correction', 'helper_version', 'ok_jobs', 'failed_jobs', 'last_error', 'updated_at']),
            'jobs' => $user->printJobs()->latest('id')->limit(20)->get(['id', 'count', 'sheets', 'paper', 'status', 'kind', 'route', 'printer_model', 'error', 'debited', 'created_at']),
            'ledger' => $user->quotaLedger()->latest('id')->limit(20)->get(['id', 'type', 'sheets_delta', 'balance_after', 'reference', 'created_at']),
            'payments' => $user->payments()->latest('id')->limit(10)->get(['id', 'amount', 'method', 'plan', 'status', 'invoice_no', 'created_at']),
            'tickets' => $user->supportTickets()->latest('id')->limit(10)->get(['id', 'message', 'status', 'reply', 'created_at']),
        ]);
    }

    public function quota(Request $request, User $user, QuotaService $quota): RedirectResponse
    {
        $v = $request->validate(['sheets' => ['required', 'integer', 'between:-500,500', 'not_in:0'], 'note' => ['nullable', 'string', 'max:120']]);
        $quota->adjust($user, 'admin_adjust', $v['sheets'], 'admin:'.$request->user('admin')->id.(! empty($v['note']) ? ' '.$v['note'] : ''));
        AdminActivity::record($request, 'shop.quota', $user, ['sheets' => $v['sheets'], 'note' => $v['note'] ?? null]);

        return back()->with('ok', ($v['sheets'] > 0 ? '+' : '').$v['sheets'].' sheets');
    }

    public function plan(Request $request, User $user): RedirectResponse
    {
        $v = $request->validate(['plan' => ['required', 'in:free,basic,pro'], 'days' => ['nullable', 'integer', 'between:1,366']]);
        Subscription::query()->where('user_id', $user->id)->where('status', 'active')->update(['status' => 'cancelled', 'ends_at' => now()]);
        if ($v['plan'] !== 'free') {
            Subscription::query()->create(['user_id' => $user->id, 'plan' => $v['plan'], 'status' => 'active', 'starts_at' => now(), 'ends_at' => now()->addDays($v['days'] ?? 30)]);
        }

        AdminActivity::record($request, 'shop.plan', $user, ['plan' => $v['plan'], 'days' => $v['days'] ?? 30]);

        return back()->with('ok', 'Plan → '.strtoupper($v['plan']));
    }

    public function block(Request $request, User $user): RedirectResponse
    {
        $user->forceFill(['status' => $user->isBlocked() ? 'active' : 'blocked'])->save();
        if ($user->isBlocked()) {
            $user->tokens()->delete();
        }
        AdminActivity::record($request, $user->isBlocked() ? 'shop.blocked' : 'shop.unblocked', $user);

        return back()->with('ok', $user->isBlocked() ? 'Blocked (logged out everywhere)' : 'Unblocked');
    }
}
