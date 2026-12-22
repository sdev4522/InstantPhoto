<?php

namespace App\Http\Middleware;

use Closure;
use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\Response;

/** A blocked or deleted account loses API access immediately, even with a still-valid token. */
class EnsureUserActive
{
    public function handle(Request $request, Closure $next): Response
    {
        $user = $request->user();
        if ($user !== null && $user->status !== 'active') {
            $user->currentAccessToken()?->delete();

            return response()->json(['message' => 'Your account has been blocked. Please contact support.', 'error' => 'account_blocked'], 403);
        }

        return $next($request);
    }
}
