<?php

namespace App\Http\Middleware;

use Illuminate\Http\Request;
use Inertia\Middleware;

class HandleInertiaRequests extends Middleware
{
    protected $rootView = 'console';

    public function share(Request $request): array
    {
        $admin = $request->user('admin');

        return array_merge(parent::share($request), [
            'admin' => $admin ? ['name' => $admin->name, 'email' => $admin->email, 'role' => $admin->role] : null,
            'flash' => fn () => ['ok' => $request->session()->get('ok'), 'error' => $request->session()->get('error')],
        ]);
    }
}
