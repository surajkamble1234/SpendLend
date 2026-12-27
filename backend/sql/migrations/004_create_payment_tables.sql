CREATE TABLE `payments` (
  `id` int NOT NULL AUTO_INCREMENT,
  `group_id` int NOT NULL,
  `payer_user_id` int NOT NULL,
  `receiver_user_id` int NOT NULL,
  `amount_paise` bigint unsigned NOT NULL,
  `payment_date` date NOT NULL,
  `payment_method` enum('cash','upi','bank_transfer','card','other') NOT NULL,
  `note` varchar(255) DEFAULT NULL,
  -- Global idempotency token: the same client_reference must never be reused for another payment.
  `client_reference` varchar(100) DEFAULT NULL,
  `created_by_user_id` int NOT NULL,
  `created_at` timestamp NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uniq_payments_client_reference` (`client_reference`),
  KEY `idx_payments_group_date` (`group_id`,`payment_date`),
  KEY `idx_payments_group_payer` (`group_id`,`payer_user_id`),
  KEY `idx_payments_group_receiver` (`group_id`,`receiver_user_id`),
  KEY `idx_payments_payer` (`payer_user_id`),
  KEY `idx_payments_receiver` (`receiver_user_id`),
  CONSTRAINT `fk_payments_group`
    FOREIGN KEY (`group_id`) REFERENCES `spend_groups` (`id`) ON DELETE RESTRICT,
  CONSTRAINT `fk_payments_payer`
    FOREIGN KEY (`payer_user_id`) REFERENCES `users` (`id`) ON DELETE RESTRICT,
  CONSTRAINT `fk_payments_receiver`
    FOREIGN KEY (`receiver_user_id`) REFERENCES `users` (`id`) ON DELETE RESTRICT,
  CONSTRAINT `fk_payments_created_by`
    FOREIGN KEY (`created_by_user_id`) REFERENCES `users` (`id`) ON DELETE RESTRICT,
  CONSTRAINT `chk_payments_amount_positive` CHECK ((`amount_paise` > 0)),
  CONSTRAINT `chk_payments_amount_safe` CHECK ((`amount_paise` <= 9007199254740991)),
  CONSTRAINT `chk_payments_distinct_parties` CHECK ((`payer_user_id` <> `receiver_user_id`))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
