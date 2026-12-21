<?php

namespace Tests\Feature;

use App\Filament\Resources\AdminUsers\AdminUserResource;
use App\Filament\Resources\AppConfigs\AppConfigResource;
use App\Filament\Resources\Payments\PaymentResource;
use App\Filament\Resources\Subscriptions\SubscriptionResource;
use App\Filament\Resources\SupportTickets\SupportTicketResource;
use App\Filament\Resources\Users\UserResource;
use App\Models\AdminUser;
use Database\Seeders\DatabaseSeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

class AdminPanelTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        $this->seed(DatabaseSeeder::class);
    }

    public function test_admin_login_page_loads_and_panel_redirects_guests(): void
    {
        $this->get('/admin')->assertRedirect('/admin/login');
        $this->get('/admin/login')->assertOk();
    }

    public function test_super_admin_can_access_dashboard_and_all_resources(): void
    {
        $superAdmin = AdminUser::query()->where('role', 'super_admin')->firstOrFail();

        $this->actingAs($superAdmin, 'admin');

        $this->get('/admin')->assertOk();
        $this->get('/admin/users')->assertOk();
        $this->get('/admin/app-configs')->assertOk();
        $this->get('/admin/support-tickets')->assertOk();

        $this->assertTrue(AppConfigResource::canAccess());
        $this->assertTrue(AdminUserResource::canAccess());
        $this->assertTrue(PaymentResource::canAccess());
        $this->assertTrue(SubscriptionResource::canAccess());
        $this->assertTrue(UserResource::canAccess());
        $this->assertTrue(SupportTicketResource::canAccess());
    }

    public function test_support_role_is_restricted_to_users_and_tickets(): void
    {
        $support = AdminUser::query()->create([
            'name' => 'Support Agent',
            'email' => 'support@turantphoto.in',
            'password' => 'Secret@123',
            'role' => 'support',
        ]);

        $this->actingAs($support, 'admin');

        $this->get('/admin')->assertOk();
        $this->get('/admin/users')->assertOk();
        $this->get('/admin/support-tickets')->assertOk();
        $this->get('/admin/app-configs')->assertForbidden();

        $this->assertFalse(AppConfigResource::canAccess());
        $this->assertFalse(AdminUserResource::canAccess());
        $this->assertFalse(PaymentResource::canAccess());
        $this->assertFalse(SubscriptionResource::canAccess());
        $this->assertTrue(UserResource::canAccess());
        $this->assertTrue(SupportTicketResource::canAccess());
    }
}
