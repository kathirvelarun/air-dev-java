package com.amex.air.repository;

import com.amex.air.domain.AlertGroup;
import jakarta.persistence.LockModeType;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Lock;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import java.time.OffsetDateTime;
import java.util.List;
import java.util.UUID;

public interface AlertGroupRepository extends JpaRepository<AlertGroup, UUID> {

    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("""
        SELECT ag FROM AlertGroup ag
        WHERE ag.dedupKey = :dedupKey
          AND ag.lastSeen >= :windowStart
        ORDER BY ag.lastSeen DESC
        """)
    List<AlertGroup> findOpenGroups(
        @Param("dedupKey") String dedupKey,
        @Param("windowStart") OffsetDateTime windowStart
    );
}
