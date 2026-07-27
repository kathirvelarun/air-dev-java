package com.amex.air.dto;

import java.util.UUID;

public record UserDto(UUID id, String name, String role) {}
