<?php

namespace Tests\Feature;

use App\Models\AdminActivity;
use App\Models\AdminUser;
use App\Models\AppConfig;
use App\Models\PrintJob;
use App\Models\SupportTicket;
use App\Models\User;
use App\Services\QuotaService;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Hash;
use Inertia\Testing\AssertableInertia as Assert;
use Tests\TestCase;

/** Admin v2 (Inertia "Console") at /console. */
class ConsoleTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        $this->withoutVite();
    }

    private function admin(string $role = 'super_admin'): AdminUser
    {
        return AdminUser::query()->forceCreate(['name' => 'A', 'email' => "{$role}@t.in", 'password' => Hash::make('secret-pass'), 'role' => $role]);
    }

    public function test_guests_are_sent_to_login_and_login_works(): void
    {
        $this->get('/console/dashboard')->assertRedirect('/console/login');
        $this->get('/console/login')->assertOk()->assertInertia(fn (Assert $p) => $p->component('Login'));
        $this->admin();
        $this->post('/console/login', ['email' => 'super_admin@t.in', 'password' => 'nope'])->assertSessionHasErrors('email');
        $this->post('/console/login', ['email' => 'super_admin@t.in', 'password' => 'secret-pass'])->assertRedirect('/console/dashboard');
        $this->assertAuthenticated('admin');
    }

    public function test_dashboard_kpis_render(): void
    {
        $u = User::factory()->create();
        app(QuotaService::class)->grantInitialFreeQuota($u);
        $this->actingAs($this->admin(), 'admin')->get('/console/dashboard')->assertOk()
            ->assertInertia(fn (Assert $p) => $p->component('Dashboard')->where('kpi.users', 1)->has('series', 30)->has('activity'));
    }

    public function test_support_role_cannot_see_money_or_config(): void
    {
        $support = $this->admin('support');
        $u = User::factory()->create();
        $this->actingAs($support, 'admin');
        $this->get('/console/users')->assertOk();
        $this->get("/console/users/{$u->id}")->assertOk();
        $this->get('/console/support')->assertOk();
        foreach (['/console/dashboard', '/console/payments', '/console/config', '/console/referrals', '/console/printers', '/console/broadcast'] as $url) {
            $this->get($url)->assertForbidden();
        }
        $this->post("/console/users/{$u->id}/plan", ['plan' => 'pro'])->assertForbidden();
        $this->get('/console')->assertRedirect('/console/users');
    }

    public function test_user_actions_quota_plan_block_and_search(): void
    {
        $u = User::factory()->create(['mobile' => '9000000001', 'shop_name' => 'Sharma CSC']);
        app(QuotaService::class)->grantInitialFreeQuota($u);
        $token = $u->createToken('t')->plainTextToken;
        $this->actingAs($this->admin(), 'admin');

        $this->get('/console/users?q=Sharma')->assertInertia(fn (Assert $p) => $p->component('Users/Index')->has('users.data', 1)->where('users.data.0.quota', 20));
        $this->post("/console/users/{$u->id}/quota", ['sheets' => 5, 'note' => 'jam'])->assertSessionHas('ok');
        $this->assertSame(25, $u->quotaBalance());
        $this->post("/console/users/{$u->id}/quota", ['sheets' => 0])->assertSessionHasErrors('sheets');

        $this->post("/console/users/{$u->id}/plan", ['plan' => 'pro', 'days' => 30]);
        $this->assertSame('pro', $u->fresh()->currentPlan());
        $this->post("/console/users/{$u->id}/plan", ['plan' => 'free']);
        $this->assertSame('free', $u->fresh()->currentPlan());

        $this->post("/console/users/{$u->id}/block");
        $this->assertTrue($u->fresh()->isBlocked());
        $this->assertSame(0, $u->tokens()->count());
        $this->assertNotEmpty($token);
    }

    public function test_config_save_is_validated_and_served_to_apps(): void
    {
        $this->actingAs($this->admin(), 'admin');
        $cfg = $this->get('/console/config')->assertOk()->viewData('page')['props']['config'];
        $cfg['free_sheets'] = 30;
        $cfg['printer']['ipp_blocked_models'] = ['HP Smart Tank 515'];
        $this->post('/console/config', $cfg)->assertSessionHas('ok');
        $this->getJson('/api/config')->assertJsonPath('free_sheets', 30)->assertJsonPath('printer.ipp_blocked_models', ['HP Smart Tank 515']);
        $this->assertSame(30, AppConfig::getInt('free_sheets'));

        $bad = $cfg;
        $bad['min_app_version'] = 'latest';
        $this->post('/console/config', $bad)->assertSessionHasErrors('min_app_version');
    }

    public function test_support_reply(): void
    {
        $t = SupportTicket::query()->create(['user_id' => User::factory()->create()->id, 'message' => 'printer not found', 'status' => 'open']);
        $this->actingAs($this->admin('support'), 'admin')
            ->post("/console/support/{$t->id}", ['reply' => 'Helper chalu karo', 'status' => 'resolved'])->assertSessionHas('ok');
        $this->assertSame(['resolved', 'Helper chalu karo'], [$t->fresh()->status, $t->fresh()->reply]);
    }

    public function test_old_admin_urls_redirect_to_console(): void
    {
        $this->get('/admin')->assertRedirect('/console');
        $this->get('/admin/users/5/edit')->assertRedirect('/console');
    }

    public function test_dashboard_ranges_and_deltas(): void
    {
        $u = User::factory()->create();
        PrintJob::query()->create(['user_id' => $u->id, 'count' => 8, 'sheets' => 3, 'paper' => '4x6', 'status' => 'done', 'route' => 'helper']);
        $this->actingAs($this->admin(), 'admin');
        foreach ([7, 30, 90] as $r) {
            $this->get("/console/dashboard?range={$r}")->assertInertia(fn (Assert $p) => $p->component('Dashboard')
                ->where('range', $r)->has('series', $r)->where('kpi.sheets.value', 3)->has('planMix', 3)->has('topShops', 1));
        }
        $this->get('/console/dashboard?range=999')->assertInertia(fn (Assert $p) => $p->where('range', 30));
    }

    public function test_admin_actions_are_logged_and_visible(): void
    {
        $u = User::factory()->create();
        $this->actingAs($this->admin(), 'admin');
        $this->post("/console/users/{$u->id}/quota", ['sheets' => 10]);
        $this->post("/console/users/{$u->id}/block");
        $this->assertSame(['shop.quota', 'shop.blocked'], AdminActivity::query()->orderBy('id')->pluck('action')->all());
        $this->get('/console/activity')->assertInertia(fn (Assert $p) => $p->component('Activity')->has('items.data', 2));
        $this->get('/console/dashboard')->assertInertia(fn (Assert $p) => $p->has('activity', 2));
    }

    public function test_team_management_guards(): void
    {
        $me = $this->admin();
        $this->actingAs($me, 'admin');
        $this->post('/console/team', ['name' => 'Sita', 'email' => 'sita@t.in', 'role' => 'support', 'password' => 'short'])->assertSessionHasErrors('password');
        $this->post('/console/team', ['name' => 'Sita', 'email' => 'sita@t.in', 'role' => 'support', 'password' => 'support-pass-123'])->assertSessionHas('ok');
        $sita = AdminUser::query()->where('email', 'sita@t.in')->firstOrFail();
        $this->post("/console/team/{$me->id}", ['role' => 'support'])->assertSessionHas('error');
        $this->assertTrue($me->fresh()->isSuperAdmin());
        $this->delete("/console/team/{$me->id}")->assertSessionHas('error');
        $this->delete("/console/team/{$sita->id}")->assertSessionHas('ok');
        $this->assertNull(AdminUser::query()->find($sita->id));

        $support = $this->admin('support');
        $this->actingAs($support, 'admin')->get('/console/team')->assertForbidden();
        $this->get('/console/prints')->assertForbidden();
        $this->get('/console/users-export')->assertForbidden();
    }

    public function test_prints_search_and_exports(): void
    {
        $u = User::factory()->create(['shop_name' => 'Gupta Digital', 'mobile' => '9123400000']);
        PrintJob::query()->create(['user_id' => $u->id, 'count' => 8, 'paper' => '4x6', 'status' => 'failed', 'route' => 'ipp', 'error' => 'PAPER_OUT', 'printer_model' => 'EPSON L805']);
        $this->actingAs($this->admin(), 'admin');
        $this->get('/console/prints?status=failed&route=ipp')->assertInertia(fn (Assert $p) => $p->component('Prints')->has('jobs.data', 1));
        $this->get('/console/prints?status=done')->assertInertia(fn (Assert $p) => $p->has('jobs.data', 0));
        $this->getJson('/console/search?q=Gupta')->assertOk()->assertJsonPath('0.shop_name', 'Gupta Digital');
        $this->getJson('/console/search?q=G')->assertExactJson([]);
        $csv = $this->get('/console/prints-export?status=failed')->assertOk()->streamedContent();
        $this->assertStringContainsString('PAPER_OUT', $csv);
        $this->assertStringContainsString('9123400000', $this->get('/console/users-export')->streamedContent());
    }
}
