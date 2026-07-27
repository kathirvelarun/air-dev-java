package com.amex.air.repository;

import com.amex.air.domain.Alert;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import java.util.List;
import java.util.Optional;
import java.util.UUID;

public interface AlertRepository extends JpaRepository<Alert, UUID> {

    Optional<Alert> findBySourceAndSourceId(String source, String sourceId);

    List<Alert> findByAlertGroupIdOrderByCreatedAtDesc(UUID alertGroupId);

    @Query("""
        SELECT a FROM Alert a
        WHERE (:source IS NULL OR a.source = :source)
          AND (:service IS NULL OR a.service = :service)
        ORDER BY a.createdAt DESC
        """)
    Page<Alert> findFiltered(
        @Param("source") String source,
        @Param("service") String service,
        Pageable pageable
    );
}
