package com.amex.air;

import com.amex.air.domain.User;
import com.amex.air.repository.UserRepository;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.ApplicationArguments;
import org.springframework.boot.ApplicationRunner;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Component;

@Component
public class DataInitializer implements ApplicationRunner {

    private static final Logger log = LoggerFactory.getLogger(DataInitializer.class);

    private final UserRepository userRepository;
    private final PasswordEncoder passwordEncoder;

    public DataInitializer(UserRepository userRepository, PasswordEncoder passwordEncoder) {
        this.userRepository = userRepository;
        this.passwordEncoder = passwordEncoder;
    }

    @Override
    public void run(ApplicationArguments args) {
        if (userRepository.count() > 0) return;

        userRepository.save(new User(
                "SRE Engineer",
                "sre@air.dev",
                passwordEncoder.encode("password"),
                "SRE_ENGINEER"
        ));

        userRepository.save(new User(
                "Incident Commander",
                "commander@air.dev",
                passwordEncoder.encode("password"),
                "INCIDENT_COMMANDER"
        ));

        log.info("Demo users seeded — sre@air.dev / commander@air.dev (password: 'password')");
    }
}
