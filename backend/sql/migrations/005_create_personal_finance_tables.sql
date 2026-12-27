CREATE TABLE `personal_categories` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `user_id` int NOT NULL,
  `name` varchar(50) NOT NULL,
  `type` enum('income','expense') NOT NULL,
  `created_at` timestamp NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` timestamp NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uniq_personal_categories_id_user_type` (`id`, `user_id`, `type`),
  UNIQUE KEY `uniq_personal_categories_user_type_name` (`user_id`, `type`, `name`),
  KEY `idx_personal_categories_user_type` (`user_id`, `type`),
  CONSTRAINT `fk_personal_categories_user`
    FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE `personal_transactions` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `user_id` int NOT NULL,
  `category_id` bigint unsigned DEFAULT NULL,
  `type` enum('income','expense') NOT NULL,
  `amount_paise` bigint unsigned NOT NULL,
  `transaction_date` date NOT NULL,
  `description` varchar(255) DEFAULT NULL,
  `payment_method` enum('cash','upi','bank_transfer','card','other') DEFAULT NULL,
  `note` varchar(255) DEFAULT NULL,
  `created_at` timestamp NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` timestamp NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_personal_tx_user_date` (`user_id`, `transaction_date`),
  KEY `idx_personal_tx_user_type_date` (`user_id`, `type`, `transaction_date`),
  KEY `idx_personal_tx_user_category_date` (`user_id`, `category_id`, `transaction_date`),
  KEY `idx_personal_tx_category_owner_type` (`category_id`, `user_id`, `type`),
  CONSTRAINT `fk_personal_tx_user`
    FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE RESTRICT,
  CONSTRAINT `fk_personal_tx_category_owner_type`
    FOREIGN KEY (`category_id`, `user_id`, `type`) REFERENCES `personal_categories` (`id`, `user_id`, `type`) ON DELETE RESTRICT,
  CONSTRAINT `chk_personal_tx_amount_positive` CHECK ((`amount_paise` > 0)),
  CONSTRAINT `chk_personal_tx_amount_safe` CHECK ((`amount_paise` <= 9007199254740991))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
