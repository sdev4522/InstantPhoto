<?php

namespace App\Http\Controllers\Console;

use App\Http\Controllers\Controller;
use App\Models\User;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

/** Command palette (⌘K) shop lookup. */
class SearchController extends Controller
{
    public function __invoke(Request $request): JsonResponse
    {
        $q = trim((string) $request->query('q'));
        if (mb_strlen($q) < 2) {
            return response()->json([]);
        }

        return response()->json(User::query()->where('status', '!=', 'deleted')
            ->where(fn ($w) => $w->where('mobile', 'like', "%{$q}%")->orWhere('name', 'like', "%{$q}%")
                ->orWhere('shop_name', 'like', "%{$q}%")->orWhere('email', 'like', "%{$q}%")->orWhere('referral_code', $q))
            ->limit(8)->get(['id', 'name', 'shop_name', 'mobile', 'city']));
    }
}
