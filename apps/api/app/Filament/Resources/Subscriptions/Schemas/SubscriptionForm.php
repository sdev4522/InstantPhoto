<?php

namespace App\Filament\Resources\Subscriptions\Schemas;

use Filament\Forms\Components\DateTimePicker;
use Filament\Forms\Components\Select;
use Filament\Forms\Components\TextInput;
use Filament\Schemas\Schema;

class SubscriptionForm
{
    public static function configure(Schema $schema): Schema
    {
        return $schema
            ->components([
                Select::make('user_id')
                    ->relationship('user', 'mobile')
                    ->searchable()
                    ->required(),
                Select::make('plan')
                    ->options(['free' => 'Free', 'basic' => 'Basic', 'pro' => 'Pro'])
                    ->required(),
                Select::make('status')
                    ->options(['active' => 'Active', 'expired' => 'Expired', 'cancelled' => 'Cancelled'])
                    ->required(),
                DateTimePicker::make('starts_at'),
                DateTimePicker::make('ends_at'),
                TextInput::make('razorpay_subscription_id')->maxLength(255),
                TextInput::make('play_purchase_token')->maxLength(255),
            ]);
    }
}
