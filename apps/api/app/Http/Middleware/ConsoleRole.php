<?php

namespace App\Http\Middleware;

use Closure;
use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\Response;

/** super_admin: everything. support: users + support tickets only. */
class ConsoleRole
{
    public function handle(Request $request, Closure $next, string $role = 'support'): Response
    {
        $admin = $request->user('admin');
        if (! $admin || ! in_array($admin->role, ['super_admin', 'support'], true)) {
            abort(403);
        }
        if ($role === 'super_admin' && ! $admin->isSuperAdmin()) {
            abort(403);
        }

        return $next($request);
    }
}
