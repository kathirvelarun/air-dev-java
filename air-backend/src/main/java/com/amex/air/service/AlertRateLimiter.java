package com.amex.air.service;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;

import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.atomic.AtomicInteger;

@Component
public class AlertRateLimiter {

    @Value("${air.alerts.rate-limit-per-minute:60}")
    private int limitPerMinute;

    private final ConcurrentHashMap<String, WindowCounter> counters = new ConcurrentHashMap<>();

    public boolean tryAcquire(String source) {
        long currentWindow = System.currentTimeMillis() / 60_000;
        WindowCounter counter = counters.compute(source, (k, existing) -> {
            if (existing == null || existing.window != currentWindow) {
                return new WindowCounter(currentWindow);
            }
            return existing;
        });
        return counter.count.incrementAndGet() <= limitPerMinute;
    }

    private static class WindowCounter {
        final long window;
        final AtomicInteger count = new AtomicInteger(0);

        WindowCounter(long window) {
            this.window = window;
        }
    }
}
