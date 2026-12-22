<?php

namespace App\Http\Controllers\Console;

use App\Http\Controllers\Controller;
use App\Models\AdminActivity;
use App\Models\AppConfig;
use App\Models\Payment;
use App\Models\PrintJob;
use App\Models\Subscription;
use App\Models\SupportTicket;
use App\Models\User;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Http\Request;
use Illuminate\Support\Carbon;
use Inertia\Inertia;
use Inertia\Response;

class DashboardController extends Controller
{
    private const PAID = ['paid', 'captured'];

    public function __invoke(Request $request): Response
    {
        $days = in_array((int) $request->query('range'), [7, 30, 90], true) ? (int) $request->query('range') : 30;
        $now = now();
        $from = $now->copy()->subDays($days - 1)->startOfDay();
        $prevFrom = $from->copy()->subDays($days);

        $printed = fn () => PrintJob::query()->where('status', 'done')->where('kind', '!=', 'test');
        $paid = fn () => Payment::query()->whereIn('status', self::PAID);

        // Daily series (one query each, grouped by day).
        $daily = fn (Builder $q, string $agg) => $q->where('created_at', '>=', $prevFrom)
            ->selectRaw("DATE(created_at) d, {$agg} v")->groupBy('d')->pluck('v', 'd');
        $sheetsByDay = $daily($printed(), 'SUM(sheets)');
        $revenueByDay = $daily($paid(), 'SUM(amount)');
        $signupsByDay = $daily(User::query(), 'COUNT(*)');
        $shopsByDay = $printed()->where('created_at', '>=', $from)->selectRaw('DATE(created_at) d, COUNT(DISTINCT user_id) v')->groupBy('d')->pluck('v', 'd');

        $series = [];
        $sum = ['sheets' => [0, 0], 'revenue' => [0, 0], 'signups' => [0, 0]];
        for ($i = -$days; $i < $days; $i++) {
            $d = $from->copy()->addDays($i)->toDateString();
            $row = ['date' => $d, 'sheets' => (int) ($sheetsByDay[$d] ?? 0), 'revenue' => (float) ($revenueByDay[$d] ?? 0), 'signups' => (int) ($signupsByDay[$d] ?? 0), 'shops' => (int) ($shopsByDay[$d] ?? 0)];
            foreach ($sum as $k => $_) {
                $sum[$k][$i < 0 ? 1 : 0] += $row[$k];
            }
            if ($i >= 0) {
                $series[] = $row;
            }
        }

        $activeShops = fn (Carbon $a, Carbon $b) => $printed()->whereBetween('created_at', [$a, $b])->distinct('user_id')->count('user_id');
        $public = AppConfig::publicPayload();
        $activeSubs = Subscription::query()->whereIn('plan', ['basic', 'pro'])->where('status', 'active')
            ->where(fn ($q) => $q->whereNull('ends_at')->orWhere('ends_at', '>', $now))->get(['plan']);
        $mrr = $activeSubs->sum(fn ($s) => $public['prices'][$s->plan] ?? 0);
        $users = User::query()->where('status', '!=', 'deleted')->count();
        $paidEver = Subscription::query()->whereIn('plan', ['basic', 'pro'])->distinct('user_id')->count('user_id');
        $churned = Subscription::query()->whereIn('plan', ['basic', 'pro'])->where('status', '!=', 'active')
            ->whereBetween('ends_at', [$from, $now])->count();

        $routes = PrintJob::query()->where('created_at', '>=', $from)->whereNotNull('route')
            ->selectRaw("route, COUNT(*) total, SUM(CASE WHEN status = 'failed' THEN 1 ELSE 0 END) failed")
            ->groupBy('route')->get()->map(fn ($r) => ['route' => $r->route, 'total' => (int) $r->total, 'failed' => (int) $r->failed]);

        $top = $printed()->where('created_at', '>=', $from)->selectRaw('user_id, SUM(sheets) sheets, COUNT(*) jobs')
            ->groupBy('user_id')->orderByDesc('sheets')->limit(6)->with('user:id,name,shop_name,city')->get()
            ->map(fn ($r) => ['id' => $r->user_id, 'name' => $r->user?->shop_name ?: $r->user?->name ?: 'Shop #'.$r->user_id, 'city' => $r->user?->city, 'sheets' => (int) $r->sheets, 'jobs' => (int) $r->jobs]);

        $errors = PrintJob::query()->where('created_at', '>=', $from)->whereNotNull('error')
            ->selectRaw('error, COUNT(*) n')->groupBy('error')->orderByDesc('n')->limit(5)->get();

        return Inertia::render('Dashboard', [
            'range' => $days,
            'kpi' => [
                'revenue' => ['value' => $sum['revenue'][0], 'prev' => $sum['revenue'][1]],
                'sheets' => ['value' => $sum['sheets'][0], 'prev' => $sum['sheets'][1]],
                'signups' => ['value' => $sum['signups'][0], 'prev' => $sum['signups'][1]],
                'active_shops' => ['value' => $activeShops($from, $now), 'prev' => $activeShops($prevFrom, $from)],
                'mrr' => $mrr,
                'paying' => $activeSubs->count(),
                'users' => $users,
                'conversion_pct' => $users ? round($paidEver * 100 / $users, 1) : 0,
                'churn_pct' => ($activeSubs->count() + $churned) ? round($churned * 100 / ($activeSubs->count() + $churned), 1) : 0,
            ],
            'series' => $series,
            'planMix' => [
                ['plan' => 'Free', 'n' => max(0, $users - $activeSubs->count())],
                ['plan' => 'Basic', 'n' => $activeSubs->where('plan', 'basic')->count()],
                ['plan' => 'Pro', 'n' => $activeSubs->where('plan', 'pro')->count()],
            ],
            'routes' => $routes,
            'topShops' => $top,
            'errors' => $errors,
            'attention' => [
                'open_tickets' => SupportTicket::query()->where('status', 'open')->count(),
                'failed_today' => PrintJob::query()->where('status', 'failed')->where('created_at', '>=', $now->copy()->startOfDay())->count(),
                'pending_payments' => Payment::query()->where('status', 'pending')->where('created_at', '>=', $now->copy()->subDay())->count(),
            ],
            'activity' => AdminActivity::query()->with('admin:id,name')->latest('id')->limit(8)->get()
                ->map(fn ($a) => ['id' => $a->id, 'admin' => $a->admin?->name ?? 'System', 'action' => $a->action, 'subject' => $a->subject_type ? "{$a->subject_type} #{$a->subject_id}" : null, 'meta' => $a->meta, 'at' => $a->created_at?->diffForHumans()]),
        ]);
    }
}
