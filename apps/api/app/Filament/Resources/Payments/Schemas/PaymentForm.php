<?php

namespace App\Filament\Resources\Payments\Schemas;

use Filament\Forms\Components\Select;
use Filament\Forms\Components\TextInput;
use Filament\Schemas\Schema;

class PaymentForm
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
                    ->options(['basic' => 'Basic', 'pro' => 'Pro']),
                TextInput::make('amount')->numeric()->required()->prefix('₹'),
                TextInput::make('currency')->default('INR')->maxLength(3)->required(),
                Select::make('method')
                    ->options(['razorpay' => 'Razorpay', 'play_store' => 'Play Store'])
                    ->required(),
                Select::make('status')
                    ->options([
                        'pending' => 'Pending',
                        'paid' => 'Paid',
                        'failed' => 'Failed',
                        'refunded' => 'Refunded',
                    ])
                    ->required(),
                TextInput::make('gateway_payment_id')->maxLength(255),
                TextInput::make('invoice_no')->maxLength(64),
            ]);
    }
}
