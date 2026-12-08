CREATE TABLE `database_instance` (
	`id` text PRIMARY KEY NOT NULL
);
--> statement-breakpoint
INSERT INTO `database_instance` (`id`) VALUES (lower(hex(randomblob(8))));
