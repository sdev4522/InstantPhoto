<?php

namespace App\Http\Controllers\Console;

use App\Http\Controllers\Controller;
use App\Models\AdminActivity;
use App\Models\AdminUser;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Illuminate\Validation\Rules\Password;
use Inertia\Inertia;
use Inertia\Response;

/** Console team (admin_users) management — super admin only. */
class TeamController extends Controller
{
    public function index(): Response
    {
        return Inertia::render('Team', ['admins' => AdminUser::query()->orderBy('name')->get(['id', 'name', 'email', 'role', 'last_login_at', 'created_at'])]);
    }

    public function store(Request $request): RedirectResponse
    {
        $v = $request->validate([
            'name' => ['required', 'string', 'max:80'],
            'email' => ['required', 'email', 'max:160', 'unique:admin_users,email'],
            'role' => ['required', 'in:super_admin,support'],
            'password' => ['required', Password::min(10)->letters()->numbers()],
        ]);
        $admin = AdminUser::query()->create($v);
        AdminActivity::record($request, 'team.created', $admin, ['email' => $v['email'], 'role' => $v['role']]);

        return back()->with('ok', "{$v['name']} added");
    }

    public function update(Request $request, AdminUser $admin): RedirectResponse
    {
        $v = $request->validate([
            'role' => ['required', 'in:super_admin,support'],
            'password' => ['nullable', Password::min(10)->letters()->numbers()],
        ]);
        if ($admin->is($request->user('admin')) && $v['role'] !== 'super_admin') {
            return back()->with('error', 'You cannot remove your own super admin role');
        }
        $admin->role = $v['role'];
        if (! empty($v['password'])) {
            $admin->password = $v['password'];
            $admin->remember_token = null;
        }
        $admin->save();
        AdminActivity::record($request, 'team.updated', $admin, ['role' => $v['role'], 'password_reset' => ! empty($v['password'])]);

        return back()->with('ok', 'Saved');
    }

    public function destroy(Request $request, AdminUser $admin): RedirectResponse
    {
        if ($admin->is($request->user('admin'))) {
            return back()->with('error', 'You cannot remove yourself');
        }
        if ($admin->isSuperAdmin() && AdminUser::query()->where('role', 'super_admin')->count() <= 1) {
            return back()->with('error', 'At least one super admin must remain');
        }
        AdminActivity::record($request, 'team.removed', $admin, ['email' => $admin->email]);
        $admin->delete();

        return back()->with('ok', 'Removed');
    }

    public function activity(Request $request): Response
    {
        return Inertia::render('Activity', [
            'items' => AdminActivity::query()->with('admin:id,name')
                ->when($request->query('action'), fn ($q, $v) => $q->where('action', 'like', "{$v}%"))
                ->latest('id')->paginate(40)->withQueryString()
                ->through(fn ($a) => ['id' => $a->id, 'admin' => $a->admin?->name ?? 'System', 'action' => $a->action, 'subject_type' => $a->subject_type, 'subject_id' => $a->subject_id, 'meta' => $a->meta, 'ip' => $a->ip, 'at' => $a->created_at?->toIso8601String()]),
            'filters' => $request->only('action'),
        ]);
    }
}
