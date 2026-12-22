<?php

namespace Database\Factories;

use App\Models\User;
use Illuminate\Database\Eloquent\Factories\Factory;
use Illuminate\Support\Str;

/**
 * @extends Factory<User>
 */
class UserFactory extends Factory
{
    public function definition(): array
    {
        return [
            'mobile' => '9'.fake()->unique()->numerify('#########'),
            'name' => fake()->name(),
            'shop_name' => fake()->company().' CSC',
            'city' => fake()->city(),
            'state' => 'Uttar Pradesh',
            'language' => 'hi',
            'referral_code' => 'TP'.Str::upper(Str::random(6)),
            'status' => 'active',
            'remember_token' => Str::random(10),
        ];
    }

    public function blocked(): static
    {
        return $this->state(fn () => ['status' => 'blocked']);
    }
}
