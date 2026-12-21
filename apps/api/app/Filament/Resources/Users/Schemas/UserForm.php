<?php

namespace App\Filament\Resources\Users\Schemas;

use Filament\Forms\Components\Select;
use Filament\Forms\Components\TextInput;
use Filament\Schemas\Schema;

class UserForm
{
    public static function configure(Schema $schema): Schema
    {
        return $schema
            ->components([
                TextInput::make('mobile')
                    ->required()
                    ->maxLength(15)
                    ->unique(ignoreRecord: true),
                TextInput::make('name')->maxLength(120),
                TextInput::make('shop_name')->maxLength(160),
                TextInput::make('city')->maxLength(100),
                TextInput::make('state')->maxLength(100),
                Select::make('language')
                    ->options(['hi' => 'Hindi', 'en' => 'English'])
                    ->default('hi')
                    ->required(),
                Select::make('status')
                    ->options(['active' => 'Active', 'blocked' => 'Blocked'])
                    ->default('active')
                    ->required(),
                TextInput::make('referral_code')
                    ->maxLength(16)
                    ->disabled()
                    ->dehydrated(false),
            ]);
    }
}
