<?php

namespace App\Http\Controllers\Console;

use App\Http\Controllers\Controller;
use App\Models\AdminActivity;
use App\Models\AppConfig;
use App\Models\Device;
use App\Models\Payment;
use App\Models\PrinterReport;
use App\Models\Referral;
use App\Models\Subscription;
use App\Models\SupportTicket;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Log;
use Inertia\Inertia;
use Inertia\Response;

/** Payments, referrals (+fraud flags), printers matrix, config, support, broadcast. */
class OpsController extends Controller
{
    public function payments(Request $request): Response
    {
        $status = (string) $request->query('status', '');

        return Inertia::render('Payments', [
            'payments' => Payment::query()->with('user:id,name,shop_name,mobile')
                ->when($status !== '', fn ($q) => $q->where('status', $status))
                ->latest('id')->paginate(25)->withQueryString(),
            'subscriptions' => Subscription::query()->with('user:id,name,shop_name,mobile')
                ->whereIn('plan', ['basic', 'pro'])->latest('id')->limit(25)->get(),
            'filters' => ['status' => $status],
        ]);
    }

    public function referrals(): Response
    {
        $refs = Referral::query()->with(['referrer:id,name,shop_name,mobile', 'referee:id,name,shop_name,mobile'])
            ->latest('id')->limit(200)->get();

        // Fraud signals (heuristics, for a human to judge): same phone used by both sides; bursts from one referrer.
        $userIds = $refs->pluck('referrer_id')->merge($refs->pluck('referee_id'))->unique();
        $devices = Device::query()->whereIn('user_id', $userIds)->get(['user_id', 'device_id'])->groupBy('user_id')
            ->map(fn ($d) => $d->pluck('device_id')->all());
        $perDay = $refs->groupBy(fn ($r) => $r->referrer_id.'|'.$r->created_at?->toDateString())->map->count();

        $rows = $refs->map(function (Referral $r) use ($devices, $perDay) {
            $flags = [];
            if (array_intersect($devices[$r->referrer_id] ?? [], $devices[$r->referee_id] ?? [])) {
                $flags[] = 'same_device';
            }
            if (($perDay[$r->referrer_id.'|'.$r->created_at?->toDateString()] ?? 0) >= 3) {
                $flags[] = 'burst';
            }

            return [...$r->only(['id', 'status', 'rewarded_at', 'created_at']), 'referrer' => $r->referrer, 'referee' => $r->referee, 'flags' => $flags];
        });

        return Inertia::render('Referrals', ['referrals' => $rows->values()]);
    }

    public function printers(): Response
    {
        $models = PrinterReport::query()
            ->selectRaw('printer_model, route, COUNT(*) shops, SUM(ok_jobs) ok, SUM(failed_jobs) failed, AVG(scale_correction) scale, MAX(updated_at) last_seen')
            ->groupBy('printer_model', 'route')->orderByDesc('shops')->limit(200)->get()
            ->map(fn ($r) => ['printer_model' => $r->printer_model ?? '—', 'route' => $r->route, 'shops' => (int) $r->shops, 'ok' => (int) $r->ok,
                'failed' => (int) $r->failed, 'scale' => $r->scale ? round((float) $r->scale, 4) : null, 'last_seen' => $r->last_seen]);
        $errors = PrinterReport::query()->whereNotNull('last_error')->selectRaw('last_error, COUNT(*) n')->groupBy('last_error')->orderByDesc('n')->limit(10)->get();

        return Inertia::render('Printers', ['models' => $models, 'errors' => $errors, 'blocked' => AppConfig::printerConfig(AppConfig::getValue('printer'))['ipp_blocked_models']]);
    }

    public function config(): Response
    {
        $p = AppConfig::publicPayload();

        return Inertia::render('Config', ['config' => [
            'free_sheets' => $p['free_sheets'],
            'price_basic' => $p['prices']['basic'],
            'price_pro' => $p['prices']['pro'],
            'referral_reward_sheets' => AppConfig::getInt('referral_reward_sheets'),
            'referral_monthly_cap' => AppConfig::getInt('referral_monthly_cap'),
            'quota_grace_sheets' => AppConfig::getInt('quota_grace_sheets'),
            'free_reprint_minutes' => AppConfig::getInt('free_reprint_minutes'),
            'min_app_version' => $p['min_app_version'],
            'feature_flags' => $p['flags'],
            'printer' => $p['printer'],
        ]]);
    }

    public function saveConfig(Request $request): RedirectResponse
    {
        $v = $request->validate([
            'free_sheets' => ['required', 'integer', 'between:0,1000'],
            'price_basic' => ['required', 'integer', 'between:0,100000'],
            'price_pro' => ['required', 'integer', 'between:0,100000'],
            'referral_reward_sheets' => ['required', 'integer', 'between:0,1000'],
            'referral_monthly_cap' => ['required', 'integer', 'between:0,1000'],
            'quota_grace_sheets' => ['required', 'integer', 'between:0,100'],
            'free_reprint_minutes' => ['required', 'integer', 'between:0,120'],
            'min_app_version' => ['required', 'regex:/^\d+\.\d+\.\d+$/'],
            'feature_flags' => ['required', 'array'],
            'feature_flags.*' => ['boolean'],
            'printer' => ['required', 'array'],
            'printer.ipp_enabled' => ['required', 'boolean'],
            'printer.ipp_blocked_models' => ['present', 'array', 'max:200'],
            'printer.ipp_blocked_models.*' => ['string', 'max:160'],
            'printer.helper_protocol' => ['required', 'integer', 'between:1,99'],
            'printer.helper_min_version' => ['required', 'regex:/^\d+\.\d+\.\d+$/'],
            'printer.helper_download_url' => ['nullable', 'url', 'max:500'],
        ]);
        $v['printer']['helper_download_url'] ??= '';
        foreach ($v as $key => $value) {
            AppConfig::query()->updateOrCreate(['key' => $key], ['value' => $value]);
        }
        AdminActivity::record($request, 'config.saved', null, ['keys' => array_keys($v)]);

        return back()->with('ok', 'Saved. Apps pick it up on next launch.');
    }

    public function support(Request $request): Response
    {
        $status = (string) $request->query('status', 'open');

        return Inertia::render('Support', [
            'tickets' => SupportTicket::query()->with('user:id,name,shop_name,mobile')
                ->when($status !== 'all', fn ($q) => $q->where('status', $status))
                ->latest('id')->paginate(25)->withQueryString(),
            'filters' => ['status' => $status],
        ]);
    }

    public function reply(Request $request, SupportTicket $ticket): RedirectResponse
    {
        $v = $request->validate(['reply' => ['nullable', 'string', 'max:2000'], 'status' => ['required', 'in:open,resolved,closed']]);
        $ticket->fill(['reply' => $v['reply'] ?? $ticket->reply, 'status' => $v['status']])->save();
        AdminActivity::record($request, 'ticket.updated', $ticket, ['status' => $v['status']]);

        return back()->with('ok', 'Ticket #'.$ticket->id.' updated');
    }

    public function broadcast(): Response
    {
        return Inertia::render('Broadcast', ['reachable' => Device::query()->whereNotNull('fcm_token')->count()]);
    }

    public function sendBroadcast(Request $request): RedirectResponse
    {
        $v = $request->validate(['title' => ['required', 'string', 'max:60'], 'body' => ['required', 'string', 'max:240'], 'audience' => ['required', 'in:all,free,paid']]);
        $n = Device::query()->whereNotNull('fcm_token')->count();
        // FCM not wired yet (stub): log only. Replace with a queued job when FCM credentials exist.
        AdminActivity::record($request, 'broadcast.sent', null, [...$v, 'devices' => $n, 'stub' => true]);

        return back()->with('ok', "Stub: logged for {$n} devices (FCM not connected yet)");
    }
}
