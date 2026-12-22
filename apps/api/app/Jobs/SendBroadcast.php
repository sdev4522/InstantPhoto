<?php

namespace App\Jobs;

use App\Models\Device;
use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Foundation\Queue\Queueable;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Log;

/** Console → Broadcast: push via the Expo push service (FCM on Android, APNs on iOS), 100 per request. */
class SendBroadcast implements ShouldQueue
{
    use Queueable;

    public int $tries = 3;

    public function __construct(public string $title, public string $body, public string $audience) {}

    public function handle(): void
    {
        $sent = 0;
        $dead = 0;
        Device::query()->whereNotNull('fcm_token')
            ->whereHas('user', function ($u) {
                $u->where('status', 'active');
                $paid = fn ($q) => $q->whereIn('plan', ['basic', 'pro'])->where('status', 'active')->where(fn ($w) => $w->whereNull('ends_at')->orWhere('ends_at', '>', now()));
                if ($this->audience === 'paid') {
                    $u->whereHas('subscriptions', $paid);
                } elseif ($this->audience === 'free') {
                    $u->whereDoesntHave('subscriptions', $paid);
                }
            })
            ->select(['id', 'user_id', 'fcm_token'])->chunkById(100, function ($devices) use (&$sent, &$dead) {
                $devices = $devices->values();
                $messages = $devices->map(fn ($d) => ['to' => $d->fcm_token, 'title' => $this->title, 'body' => $this->body, 'sound' => 'default', 'channelId' => 'default', 'priority' => 'high'])->all();
                $req = Http::timeout(15)->acceptJson();
                if ($token = config('services.expo_push.access_token')) {
                    $req = $req->withToken($token);
                }
                $res = $req->post('https://exp.host/--/api/v2/push/send', $messages);
                if (! $res->successful()) {
                    Log::warning('broadcast.batch_failed', ['status' => $res->status()]);

                    return;
                }
                foreach ($res->json('data', []) as $i => $ticket) {
                    if (($ticket['status'] ?? '') === 'ok') {
                        $sent++;
                    } elseif (($ticket['details']['error'] ?? '') === 'DeviceNotRegistered' && isset($devices[$i])) {
                        Device::query()->whereKey($devices[$i]->id)->update(['fcm_token' => null]); // app uninstalled
                        $dead++;
                    }
                }
            });
        Log::info('broadcast.done', ['audience' => $this->audience, 'sent' => $sent, 'dead_tokens' => $dead]);
    }
}
