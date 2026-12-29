-- phpMyAdmin SQL Dump
-- version 5.2.3
-- https://www.phpmyadmin.net/
--
-- Host: localhost:3306
-- Generation Time: Dec 29, 2026 at 02:21 PM
-- Server version: 10.11.15-MariaDB-cll-lve
-- PHP Version: 8.4.29

SET SQL_MODE = "NO_AUTO_VALUE_ON_ZERO";
START TRANSACTION;
SET time_zone = "+00:00";


/*!40101 SET @OLD_CHARACTER_SET_CLIENT=@@CHARACTER_SET_CLIENT */;
/*!40101 SET @OLD_CHARACTER_SET_RESULTS=@@CHARACTER_SET_RESULTS */;
/*!40101 SET @OLD_COLLATION_CONNECTION=@@COLLATION_CONNECTION */;
/*!40101 SET NAMES utf8mb4 */;

--
-- Database: `scdevslh_storage_db`
--

-- --------------------------------------------------------

--
-- Table structure for table `changes`
--

CREATE TABLE `changes` (
  `id` bigint(20) UNSIGNED NOT NULL,
  `owner_id` int(10) UNSIGNED NOT NULL,
  `node_id` char(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `action` varchar(10) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL,
  `item_type` varchar(10) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL,
  `name` varchar(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `parent_id` char(36) CHARACTER SET ascii COLLATE ascii_bin DEFAULT NULL,
  `version` int(10) UNSIGNED DEFAULT NULL,
  `size` bigint(20) UNSIGNED DEFAULT NULL,
  `mime_type` varchar(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `hash` char(64) CHARACTER SET ascii COLLATE ascii_bin DEFAULT NULL,
  `modified_at` datetime(3) DEFAULT NULL,
  `created_at` datetime(3) DEFAULT NULL,
  `updated_at` datetime(3) DEFAULT NULL,
  `changed_at` datetime(3) NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb3 COLLATE=utf8mb3_general_ci;

--
-- Dumping data for table `changes`
--

INSERT INTO `changes` (`id`, `owner_id`, `node_id`, `action`, `item_type`, `name`, `parent_id`, `version`, `size`, `mime_type`, `hash`, `modified_at`, `created_at`, `updated_at`, `changed_at`) VALUES
(1, 2, '1107085c-c7b5-40a2-acd6-aea1ac5ca091', 'upsert', 'folder', 'Photos', NULL, 1, 0, NULL, NULL, '2026-12-29 08:09:46.783', '2026-12-29 08:09:46.783', '2026-12-29 08:09:46.783', '2026-12-29 08:09:46.783'),
(2, 2, 'd13c9e8e-3f9d-49bb-8e28-567d324b27cd', 'upsert', 'folder', 'Documents', NULL, 1, 0, NULL, NULL, '2026-12-29 08:09:46.812', '2026-12-29 08:09:46.812', '2026-12-29 08:09:46.812', '2026-12-29 08:09:46.812'),
(3, 2, 'ecd6db7e-5a7d-4715-a52a-ea92ddb45a7a', 'upsert', 'folder', 'Projects', NULL, 1, 0, NULL, NULL, '2026-12-29 08:09:46.834', '2026-12-29 08:09:46.834', '2026-12-29 08:09:46.834', '2026-12-29 08:09:46.834'),
(4, 2, '61176ef7-69ca-410c-a3da-075d1bc41927', 'upsert', 'folder', 'Reports', 'ecd6db7e-5a7d-4715-a52a-ea92ddb45a7a', 1, 0, NULL, NULL, '2026-12-29 08:09:46.855', '2026-12-29 08:09:46.855', '2026-12-29 08:09:46.855', '2026-12-29 08:09:46.855'),
(5, 2, '4d3e868e-49bf-48ba-bd9d-5847d4703fc1', 'upsert', 'file', 'report.pdf', 'd13c9e8e-3f9d-49bb-8e28-567d324b27cd', 1, 18885, 'application/pdf', '9ab42e3a1f38fb31aa685091c3083a47f6f141005fba3649e02576eb7ac36250', '2026-12-28 08:09:46.868', '2026-12-29 08:09:46.934', '2026-12-29 08:09:46.934', '2026-12-29 08:09:46.934'),
(6, 2, '0098b2f4-c19e-4e7e-980d-2c50b543d247', 'upsert', 'file', 'welcome.txt', NULL, 1, 95, 'text/plain', 'd76ffadc127f909e158b45d06fa95cc2be52a04db6796b683b290167b49bd208', '2026-12-27 08:09:46.947', '2026-12-29 08:09:46.975', '2026-12-29 08:09:46.975', '2026-12-29 08:09:46.975'),
(7, 2, '3b0c3c32-b675-4ede-8b10-6584175e8cb9', 'upsert', 'file', 'notes.md', 'd13c9e8e-3f9d-49bb-8e28-567d324b27cd', 1, 65, 'text/markdown', 'e3c2d91dc1dcd05b9ebf37b7bf33da9037441bcaee5e4233583345817f3c7d69', '2026-12-28 06:09:46.985', '2026-12-29 08:09:47.007', '2026-12-29 08:09:47.007', '2026-12-29 08:09:47.007'),
(8, 2, '0eb0752f-bbd5-4d8c-8fee-2ea331587870', 'upsert', 'file', 'backup.zip', 'ecd6db7e-5a7d-4715-a52a-ea92ddb45a7a', 1, 112644, 'application/zip', 'c2b5015d9a6ec42ee07eec917f6a6eb6ed743813df7f537898f0d1186f8a7d77', '2026-12-26 08:09:47.017', '2026-12-29 08:09:47.051', '2026-12-29 08:09:47.051', '2026-12-29 08:09:47.051'),
(9, 2, 'b2ca0a39-a635-4995-973d-acacd02f590f', 'upsert', 'file', 'clip.mp4', '1107085c-c7b5-40a2-acd6-aea1ac5ca091', 1, 327688, 'video/mp4', 'c0fab4b59bfbc90128b4e860101f98db1fd5b55d3f4bd366f6443a606914bdb0', '2026-12-29 04:09:47.063', '2026-12-29 08:09:47.095', '2026-12-29 08:09:47.095', '2026-12-29 08:09:47.095'),
(10, 2, '9329ceba-361a-4afa-b0d0-deb733b5ce25', 'upsert', 'file', 'scratch.log', 'ecd6db7e-5a7d-4715-a52a-ea92ddb45a7a', 1, 19, 'text/plain', '7ae9c830ad5c7970a9d1c4c2ec056abf2ee42b2a1bafa11800bec9ba0b9d489f', '2026-12-29 07:39:47.106', '2026-12-29 08:09:47.129', '2026-12-29 08:09:47.129', '2026-12-29 08:09:47.129'),
(11, 2, '9329ceba-361a-4afa-b0d0-deb733b5ce25', 'delete', 'file', 'scratch.log', 'ecd6db7e-5a7d-4715-a52a-ea92ddb45a7a', 1, 19, 'text/plain', '7ae9c830ad5c7970a9d1c4c2ec056abf2ee42b2a1bafa11800bec9ba0b9d489f', '2026-12-29 07:39:47.106', '2026-12-29 08:09:47.129', '2026-12-29 08:09:47.129', '2026-12-29 08:09:47.145'),
(12, 2, '0098b2f4-c19e-4e7e-980d-2c50b543d247', 'upsert', 'file', 'welcome-final.txt', NULL, 2, 95, 'text/plain', 'd76ffadc127f909e158b45d06fa95cc2be52a04db6796b683b290167b49bd208', '2026-12-29 08:09:47.177', '2026-12-29 08:09:46.975', '2026-12-29 08:09:47.177', '2026-12-29 08:09:47.177'),
(13, 2, 'b8a44bbe-cf0b-4612-8770-47a6f955bd53', 'upsert', 'file', 'photo.png', '1107085c-c7b5-40a2-acd6-aea1ac5ca091', 1, 42121, 'image/png', '9cb761c967e02900e361edbb9ef398d6ab1e72027ab35d017ffec49cefff3e99', '2026-12-29 07:09:47.267', '2026-12-29 08:09:47.293', '2026-12-29 08:09:47.293', '2026-12-29 08:09:47.293'),
(14, 2, '4eee12e5-a2d5-4fc8-b386-d0329f2d3f3a', 'upsert', 'file', 'ui-check-note.txt', NULL, 1, 42, 'text/plain', '1fe0848a6aa8254090b6d2c0b004202f3cfeb46f42f5da6f1a5ecc0df9470a55', '2026-12-29 08:12:04.546', '2026-12-29 08:12:04.599', '2026-12-29 08:12:04.599', '2026-12-29 08:12:04.599'),
(15, 2, '4eee12e5-a2d5-4fc8-b386-d0329f2d3f3a', 'delete', 'file', 'ui-check-note.txt', NULL, 1, 42, 'text/plain', '1fe0848a6aa8254090b6d2c0b004202f3cfeb46f42f5da6f1a5ecc0df9470a55', '2026-12-29 08:12:04.546', '2026-12-29 08:12:04.599', '2026-12-29 08:12:04.599', '2026-12-29 08:12:43.123'),
(16, 2, '920cb338-f0c9-4a21-979a-5bdf9ae33c0c', 'upsert', 'file', 'ui-check-note.txt', NULL, 1, 42, 'text/plain', '1fe0848a6aa8254090b6d2c0b004202f3cfeb46f42f5da6f1a5ecc0df9470a55', '2026-12-29 08:13:06.567', '2026-12-29 08:13:06.607', '2026-12-29 08:13:06.607', '2026-12-29 08:13:06.607'),
(17, 2, '920cb338-f0c9-4a21-979a-5bdf9ae33c0c', 'delete', 'file', 'ui-check-note.txt', NULL, 1, 42, 'text/plain', '1fe0848a6aa8254090b6d2c0b004202f3cfeb46f42f5da6f1a5ecc0df9470a55', '2026-12-29 08:13:06.567', '2026-12-29 08:13:06.607', '2026-12-29 08:13:06.607', '2026-12-29 08:13:15.937'),
(18, 2, '833ca4ae-6e10-4066-b888-7a4e19381dae', 'upsert', 'file', 'ui-check-note.txt', NULL, 1, 42, 'text/plain', '1fe0848a6aa8254090b6d2c0b004202f3cfeb46f42f5da6f1a5ecc0df9470a55', '2026-12-29 08:17:45.208', '2026-12-29 08:17:45.424', '2026-12-29 08:17:45.424', '2026-12-29 08:17:45.424'),
(19, 2, '833ca4ae-6e10-4066-b888-7a4e19381dae', 'delete', 'file', 'ui-check-note.txt', NULL, 1, 42, 'text/plain', '1fe0848a6aa8254090b6d2c0b004202f3cfeb46f42f5da6f1a5ecc0df9470a55', '2026-12-29 08:17:45.208', '2026-12-29 08:17:45.424', '2026-12-29 08:17:45.424', '2026-12-29 08:18:10.095'),
(20, 2, '65d3cb4b-f179-4060-b0dd-779b7195ebee', 'upsert', 'file', 'ui-check-note.txt', NULL, 1, 42, 'text/plain', '1fe0848a6aa8254090b6d2c0b004202f3cfeb46f42f5da6f1a5ecc0df9470a55', '2026-12-29 09:05:22.136', '2026-12-29 09:05:22.201', '2026-12-29 09:05:22.201', '2026-12-29 09:05:22.201'),
(21, 2, '65d3cb4b-f179-4060-b0dd-779b7195ebee', 'delete', 'file', 'ui-check-note.txt', NULL, 1, 42, 'text/plain', '1fe0848a6aa8254090b6d2c0b004202f3cfeb46f42f5da6f1a5ecc0df9470a55', '2026-12-29 09:05:22.136', '2026-12-29 09:05:22.201', '2026-12-29 09:05:22.201', '2026-12-29 09:05:32.561'),
(24, 1, 'cdb29cb5-e6b4-4653-be82-63d1bd08e7c9', 'upsert', 'folder', 'Postman Demo 1798535364637', NULL, 1, 0, NULL, NULL, '2026-12-29 09:09:24.860', '2026-12-29 09:09:24.860', '2026-12-29 09:09:24.860', '2026-12-29 09:09:24.860'),
(25, 1, '1704de23-823d-4fd8-9389-9e06876e5100', 'upsert', 'file', 'hello.txt', 'cdb29cb5-e6b4-4653-be82-63d1bd08e7c9', 1, 21, 'text/plain', '798a30340d2cff780d00be49790c165b1b10d418c9831c1aa197c1ec8a477d05', '2026-12-29 09:09:24.954', '2026-12-29 09:09:24.954', '2026-12-29 09:09:24.954', '2026-12-29 09:09:24.954'),
(26, 1, '1704de23-823d-4fd8-9389-9e06876e5100', 'upsert', 'file', 'renamed-note.txt', 'cdb29cb5-e6b4-4653-be82-63d1bd08e7c9', 2, 21, 'text/plain', '798a30340d2cff780d00be49790c165b1b10d418c9831c1aa197c1ec8a477d05', '2026-12-29 09:09:25.112', '2026-12-29 09:09:24.954', '2026-12-29 09:09:25.112', '2026-12-29 09:09:25.112'),
(27, 1, '1704de23-823d-4fd8-9389-9e06876e5100', 'upsert', 'file', 'renamed-note.txt', NULL, 3, 21, 'text/plain', '798a30340d2cff780d00be49790c165b1b10d418c9831c1aa197c1ec8a477d05', '2026-12-29 09:09:25.187', '2026-12-29 09:09:24.954', '2026-12-29 09:09:25.187', '2026-12-29 09:09:25.187'),
(28, 1, '1704de23-823d-4fd8-9389-9e06876e5100', 'delete', 'file', 'renamed-note.txt', NULL, 3, 21, 'text/plain', '798a30340d2cff780d00be49790c165b1b10d418c9831c1aa197c1ec8a477d05', '2026-12-29 09:09:25.187', '2026-12-29 09:09:24.954', '2026-12-29 09:09:25.187', '2026-12-29 09:09:25.284'),
(29, 1, 'cdb29cb5-e6b4-4653-be82-63d1bd08e7c9', 'delete', 'folder', 'Postman Demo 1798535364637', NULL, 1, 0, NULL, NULL, '2026-12-29 09:09:24.860', '2026-12-29 09:09:24.860', '2026-12-29 09:09:24.860', '2026-12-29 09:09:25.845'),
(30, 1, '2f842374-7d46-492d-87e3-c55cd9b5333d', 'upsert', 'folder', 'Postman Demo 1798535504780', NULL, 1, 0, NULL, NULL, '2026-12-29 09:11:45.010', '2026-12-29 09:11:45.010', '2026-12-29 09:11:45.010', '2026-12-29 09:11:45.010'),
(31, 1, 'd9beddcd-1d30-461e-95a7-28c86989da58', 'upsert', 'file', 'hello.txt', '2f842374-7d46-492d-87e3-c55cd9b5333d', 1, 21, 'text/plain', '798a30340d2cff780d00be49790c165b1b10d418c9831c1aa197c1ec8a477d05', '2026-12-29 09:11:45.087', '2026-12-29 09:11:45.087', '2026-12-29 09:11:45.087', '2026-12-29 09:11:45.087'),
(32, 1, 'd9beddcd-1d30-461e-95a7-28c86989da58', 'upsert', 'file', 'renamed-note.txt', '2f842374-7d46-492d-87e3-c55cd9b5333d', 2, 21, 'text/plain', '798a30340d2cff780d00be49790c165b1b10d418c9831c1aa197c1ec8a477d05', '2026-12-29 09:11:45.440', '2026-12-29 09:11:45.087', '2026-12-29 09:11:45.440', '2026-12-29 09:11:45.440'),
(33, 1, 'd9beddcd-1d30-461e-95a7-28c86989da58', 'upsert', 'file', 'renamed-note.txt', NULL, 3, 21, 'text/plain', '798a30340d2cff780d00be49790c165b1b10d418c9831c1aa197c1ec8a477d05', '2026-12-29 09:11:45.523', '2026-12-29 09:11:45.087', '2026-12-29 09:11:45.523', '2026-12-29 09:11:45.523'),
(34, 1, 'd9beddcd-1d30-461e-95a7-28c86989da58', 'delete', 'file', 'renamed-note.txt', NULL, 3, 21, 'text/plain', '798a30340d2cff780d00be49790c165b1b10d418c9831c1aa197c1ec8a477d05', '2026-12-29 09:11:45.523', '2026-12-29 09:11:45.087', '2026-12-29 09:11:45.523', '2026-12-29 09:11:45.628'),
(35, 1, '2f842374-7d46-492d-87e3-c55cd9b5333d', 'delete', 'folder', 'Postman Demo 1798535504780', NULL, 1, 0, NULL, NULL, '2026-12-29 09:11:45.010', '2026-12-29 09:11:45.010', '2026-12-29 09:11:45.010', '2026-12-29 09:11:46.180'),
(36, 1, '301d28c5-2b1c-45f7-9fbc-70a060673e29', 'upsert', 'folder', 'Postman Demo 1798536770762', NULL, 1, 0, NULL, NULL, '2026-12-29 09:32:51.103', '2026-12-29 09:32:51.103', '2026-12-29 09:32:51.103', '2026-12-29 09:32:51.103'),
(37, 1, '013704aa-fea1-4ee5-b42d-9b9c8776f4e3', 'upsert', 'file', 'hello.txt', '301d28c5-2b1c-45f7-9fbc-70a060673e29', 1, 21, 'text/plain', '798a30340d2cff780d00be49790c165b1b10d418c9831c1aa197c1ec8a477d05', '2026-12-29 09:32:51.207', '2026-12-29 09:32:51.207', '2026-12-29 09:32:51.207', '2026-12-29 09:32:51.207'),
(38, 1, '013704aa-fea1-4ee5-b42d-9b9c8776f4e3', 'upsert', 'file', 'renamed-note.txt', '301d28c5-2b1c-45f7-9fbc-70a060673e29', 2, 21, 'text/plain', '798a30340d2cff780d00be49790c165b1b10d418c9831c1aa197c1ec8a477d05', '2026-12-29 09:32:51.368', '2026-12-29 09:32:51.207', '2026-12-29 09:32:51.368', '2026-12-29 09:32:51.368'),
(39, 1, '013704aa-fea1-4ee5-b42d-9b9c8776f4e3', 'upsert', 'file', 'renamed-note.txt', NULL, 3, 21, 'text/plain', '798a30340d2cff780d00be49790c165b1b10d418c9831c1aa197c1ec8a477d05', '2026-12-29 09:32:51.454', '2026-12-29 09:32:51.207', '2026-12-29 09:32:51.454', '2026-12-29 09:32:51.454'),
(40, 1, '013704aa-fea1-4ee5-b42d-9b9c8776f4e3', 'delete', 'file', 'renamed-note.txt', NULL, 3, 21, 'text/plain', '798a30340d2cff780d00be49790c165b1b10d418c9831c1aa197c1ec8a477d05', '2026-12-29 09:32:51.454', '2026-12-29 09:32:51.207', '2026-12-29 09:32:51.454', '2026-12-29 09:32:51.572'),
(41, 1, '301d28c5-2b1c-45f7-9fbc-70a060673e29', 'delete', 'folder', 'Postman Demo 1798536770762', NULL, 1, 0, NULL, NULL, '2026-12-29 09:32:51.103', '2026-12-29 09:32:51.103', '2026-12-29 09:32:51.103', '2026-12-29 09:32:52.255'),
(44, 2, 'a42427fc-ee9a-4bfb-bb1d-84d728448f52', 'upsert', 'file', 'ui-check-note.txt', NULL, 1, 42, 'text/plain', '1fe0848a6aa8254090b6d2c0b004202f3cfeb46f42f5da6f1a5ecc0df9470a55', '2026-12-29 09:36:06.503', '2026-12-29 09:36:06.762', '2026-12-29 09:36:06.762', '2026-12-29 09:36:06.762'),
(45, 1, 'a5f52100-1ad4-49e2-b308-ce49da959048', 'upsert', 'folder', 'Mobile Sync', NULL, 1, 0, NULL, NULL, '2026-12-29 14:03:01.953', '2026-12-29 14:03:01.953', '2026-12-29 14:03:01.953', '2026-12-29 14:03:01.953'),
(46, 1, '75f3671d-a8ea-4138-baa9-06ca87a9ee58', 'upsert', 'folder', 'SelfCloud', 'a5f52100-1ad4-49e2-b308-ce49da959048', 1, 0, NULL, NULL, '2026-12-29 14:03:03.233', '2026-12-29 14:03:03.233', '2026-12-29 14:03:03.233', '2026-12-29 14:03:03.233'),
(47, 1, '01d0ee6b-9494-4e09-b963-e2642d37ad84', 'upsert', 'file', '1793859620120.jpg', '75f3671d-a8ea-4138-baa9-06ca87a9ee58', 1, 587985, 'image/jpeg', '50c719b9961bfb169a489a39d550c62ae033c210e98d390a0501e1c73376ed28', '2026-11-05 06:20:20.237', '2026-12-29 14:13:12.564', '2026-12-29 14:13:12.564', '2026-12-29 14:13:12.564'),
(48, 2, '4d3e868e-49bf-48ba-bd9d-5847d4703fc1', 'delete', 'file', 'report.pdf', 'd13c9e8e-3f9d-49bb-8e28-567d324b27cd', 1, 18885, 'application/pdf', '9ab42e3a1f38fb31aa685091c3083a47f6f141005fba3649e02576eb7ac36250', '2026-12-28 08:09:46.868', '2026-12-29 08:09:46.934', '2026-12-29 08:09:46.934', '2026-12-29 14:17:02.093'),
(49, 2, '3b0c3c32-b675-4ede-8b10-6584175e8cb9', 'delete', 'file', 'notes.md', 'd13c9e8e-3f9d-49bb-8e28-567d324b27cd', 1, 65, 'text/markdown', 'e3c2d91dc1dcd05b9ebf37b7bf33da9037441bcaee5e4233583345817f3c7d69', '2026-12-28 06:09:46.985', '2026-12-29 08:09:47.007', '2026-12-29 08:09:47.007', '2026-12-29 14:17:05.136'),
(50, 2, 'b2ca0a39-a635-4995-973d-acacd02f590f', 'delete', 'file', 'clip.mp4', '1107085c-c7b5-40a2-acd6-aea1ac5ca091', 1, 327688, 'video/mp4', 'c0fab4b59bfbc90128b4e860101f98db1fd5b55d3f4bd366f6443a606914bdb0', '2026-12-29 04:09:47.063', '2026-12-29 08:09:47.095', '2026-12-29 08:09:47.095', '2026-12-29 14:17:12.172'),
(51, 2, 'b8a44bbe-cf0b-4612-8770-47a6f955bd53', 'delete', 'file', 'photo.png', '1107085c-c7b5-40a2-acd6-aea1ac5ca091', 1, 42121, 'image/png', '9cb761c967e02900e361edbb9ef398d6ab1e72027ab35d017ffec49cefff3e99', '2026-12-29 07:09:47.267', '2026-12-29 08:09:47.293', '2026-12-29 08:09:47.293', '2026-12-29 14:17:14.903'),
(52, 2, 'd534a7b8-4b0f-407f-b8e3-a5f6f53d41f2', 'upsert', 'file', 'PXL_20261229_100552568.jpg', '1107085c-c7b5-40a2-acd6-aea1ac5ca091', 1, 2526054, 'image/jpeg', 'aa2d37f3c525712173fbdf52fb532c256fe63ad9d1f24bab4e71fc16251f9794', '2026-12-29 10:05:55.000', '2026-12-29 14:17:42.573', '2026-12-29 14:17:42.573', '2026-12-29 14:17:42.573'),
(53, 2, 'd534a7b8-4b0f-407f-b8e3-a5f6f53d41f2', 'delete', 'file', 'PXL_20261229_100552568.jpg', '1107085c-c7b5-40a2-acd6-aea1ac5ca091', 1, 2526054, 'image/jpeg', 'aa2d37f3c525712173fbdf52fb532c256fe63ad9d1f24bab4e71fc16251f9794', '2026-12-29 10:05:55.000', '2026-12-29 14:17:42.573', '2026-12-29 14:17:42.573', '2026-12-29 14:18:22.116');

-- --------------------------------------------------------

--
-- Table structure for table `counters`
--

CREATE TABLE `counters` (
  `name` varchar(32) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `value` bigint(20) UNSIGNED NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

--
-- Dumping data for table `counters`
--

INSERT INTO `counters` (`name`, `value`) VALUES
('change_seq', 53);

-- --------------------------------------------------------

--
-- Table structure for table `nodes`
--

CREATE TABLE `nodes` (
  `id` char(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `owner_id` int(10) UNSIGNED NOT NULL,
  `parent_id` varchar(36) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin DEFAULT NULL,
  `type` varchar(10) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL,
  `name` varchar(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL,
  `name_key` varchar(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL,
  `size` bigint(20) UNSIGNED NOT NULL DEFAULT 0,
  `mime_type` varchar(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `storage_key` varchar(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `hash` char(64) CHARACTER SET ascii COLLATE ascii_bin DEFAULT NULL,
  `version` int(10) UNSIGNED NOT NULL DEFAULT 1,
  `created_at` datetime(3) NOT NULL,
  `updated_at` datetime(3) NOT NULL,
  `modified_at` datetime(3) NOT NULL,
  `change_seq` bigint(20) UNSIGNED NOT NULL DEFAULT 0,
  `deleted_at` datetime(3) DEFAULT NULL,
  `share_token` varchar(64) CHARACTER SET ascii COLLATE ascii_bin DEFAULT NULL,
  `shared_at` datetime(3) DEFAULT NULL,
  `active_name_key` varchar(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin GENERATED ALWAYS AS (case when `deleted_at` is null then concat(coalesce(`parent_id`,_utf8mb4'root'),_utf8mb4':',`name_key`) else NULL end) STORED
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb3 COLLATE=utf8mb3_general_ci;

--
-- Dumping data for table `nodes`
--

INSERT INTO `nodes` (`id`, `owner_id`, `parent_id`, `type`, `name`, `name_key`, `size`, `mime_type`, `storage_key`, `hash`, `version`, `created_at`, `updated_at`, `modified_at`, `change_seq`, `deleted_at`, `share_token`, `shared_at`) VALUES
('0098b2f4-c19e-4e7e-980d-2c50b543d247', 2, NULL, 'file', 'welcome-final.txt', 'welcome-final.txt', 95, 'text/plain', 'd7/2335c02c-f5e8-4936-b73f-ff2a40de03d7', 'd76ffadc127f909e158b45d06fa95cc2be52a04db6796b683b290167b49bd208', 2, '2026-12-29 08:09:46.975', '2026-12-29 08:09:47.177', '2026-12-29 08:09:47.177', 12, NULL, NULL, NULL),
('013704aa-fea1-4ee5-b42d-9b9c8776f4e3', 1, NULL, 'file', 'renamed-note.txt', 'renamed-note.txt', 21, 'text/plain', 'users/1/79/c44d4f17-f67f-4f63-8956-80d3fa665eb1', '798a30340d2cff780d00be49790c165b1b10d418c9831c1aa197c1ec8a477d05', 3, '2026-12-29 09:32:51.207', '2026-12-29 09:32:51.572', '2026-12-29 09:32:51.454', 40, '2026-12-29 09:32:51.572', NULL, NULL),
('01d0ee6b-9494-4e09-b963-e2642d37ad84', 1, '75f3671d-a8ea-4138-baa9-06ca87a9ee58', 'file', '1793859620120.jpg', '1793859620120.jpg', 587985, 'image/jpeg', 'users/1/50/c6f35b4e-7b5e-4638-93f8-76bc829e96f6', '50c719b9961bfb169a489a39d550c62ae033c210e98d390a0501e1c73376ed28', 1, '2026-12-29 14:13:12.564', '2026-12-29 14:13:12.564', '2026-11-05 06:20:20.237', 47, NULL, 'f2rWFUoFtk95VTfyvZA3jQO4KI0rVa5q', '2026-12-29 14:15:24.063'),
('0eb0752f-bbd5-4d8c-8fee-2ea331587870', 2, 'ecd6db7e-5a7d-4715-a52a-ea92ddb45a7a', 'file', 'backup.zip', 'backup.zip', 112644, 'application/zip', 'c2/faddaf7c-65ac-4e29-a6c7-64af34408d2b', 'c2b5015d9a6ec42ee07eec917f6a6eb6ed743813df7f537898f0d1186f8a7d77', 1, '2026-12-29 08:09:47.051', '2026-12-29 08:09:47.051', '2026-12-26 08:09:47.017', 8, NULL, NULL, NULL),
('1107085c-c7b5-40a2-acd6-aea1ac5ca091', 2, NULL, 'folder', 'Photos', 'photos', 0, NULL, NULL, NULL, 1, '2026-12-29 08:09:46.783', '2026-12-29 08:09:46.783', '2026-12-29 08:09:46.783', 1, NULL, NULL, NULL),
('1704de23-823d-4fd8-9389-9e06876e5100', 1, NULL, 'file', 'renamed-note.txt', 'renamed-note.txt', 21, 'text/plain', 'users/1/79/8f59cf31-c9f6-4fd9-beda-488bfdb6f8d9', '798a30340d2cff780d00be49790c165b1b10d418c9831c1aa197c1ec8a477d05', 3, '2026-12-29 09:09:24.954', '2026-12-29 09:09:25.284', '2026-12-29 09:09:25.187', 28, '2026-12-29 09:09:25.284', NULL, NULL),
('2f842374-7d46-492d-87e3-c55cd9b5333d', 1, NULL, 'folder', 'Postman Demo 1798535504780', 'postman demo 1798535504780', 0, NULL, NULL, NULL, 1, '2026-12-29 09:11:45.010', '2026-12-29 09:11:46.180', '2026-12-29 09:11:45.010', 35, '2026-12-29 09:11:46.180', NULL, NULL),
('301d28c5-2b1c-45f7-9fbc-70a060673e29', 1, NULL, 'folder', 'Postman Demo 1798536770762', 'postman demo 1798536770762', 0, NULL, NULL, NULL, 1, '2026-12-29 09:32:51.103', '2026-12-29 09:32:52.255', '2026-12-29 09:32:51.103', 41, '2026-12-29 09:32:52.255', NULL, NULL),
('3b0c3c32-b675-4ede-8b10-6584175e8cb9', 2, 'd13c9e8e-3f9d-49bb-8e28-567d324b27cd', 'file', 'notes.md', 'notes.md', 65, 'text/markdown', 'e3/10ee9a98-71a7-433d-9a68-2e9c4d36a6af', 'e3c2d91dc1dcd05b9ebf37b7bf33da9037441bcaee5e4233583345817f3c7d69', 1, '2026-12-29 08:09:47.007', '2026-12-29 14:17:05.136', '2026-12-28 06:09:46.985', 49, '2026-12-29 14:17:05.136', NULL, NULL),
('4d3e868e-49bf-48ba-bd9d-5847d4703fc1', 2, 'd13c9e8e-3f9d-49bb-8e28-567d324b27cd', 'file', 'report.pdf', 'report.pdf', 18885, 'application/pdf', '9a/0cf096ac-ee70-4b40-9382-b7a2bb3fefdb', '9ab42e3a1f38fb31aa685091c3083a47f6f141005fba3649e02576eb7ac36250', 1, '2026-12-29 08:09:46.934', '2026-12-29 14:17:02.093', '2026-12-28 08:09:46.868', 48, '2026-12-29 14:17:02.093', NULL, NULL),
('4eee12e5-a2d5-4fc8-b386-d0329f2d3f3a', 2, NULL, 'file', 'ui-check-note.txt', 'ui-check-note.txt', 42, 'text/plain', '1f/e4e40539-e8e9-4e64-ae5b-24243d5cf831', '1fe0848a6aa8254090b6d2c0b004202f3cfeb46f42f5da6f1a5ecc0df9470a55', 1, '2026-12-29 08:12:04.599', '2026-12-29 08:12:43.123', '2026-12-29 08:12:04.546', 15, '2026-12-29 08:12:43.123', NULL, NULL),
('61176ef7-69ca-410c-a3da-075d1bc41927', 2, 'ecd6db7e-5a7d-4715-a52a-ea92ddb45a7a', 'folder', 'Reports', 'reports', 0, NULL, NULL, NULL, 1, '2026-12-29 08:09:46.855', '2026-12-29 08:09:46.855', '2026-12-29 08:09:46.855', 4, NULL, NULL, NULL),
('65d3cb4b-f179-4060-b0dd-779b7195ebee', 2, NULL, 'file', 'ui-check-note.txt', 'ui-check-note.txt', 42, 'text/plain', 'users/2/1f/75e58f08-bf07-44ca-87de-7324dbbc2d9a', '1fe0848a6aa8254090b6d2c0b004202f3cfeb46f42f5da6f1a5ecc0df9470a55', 1, '2026-12-29 09:05:22.201', '2026-12-29 09:05:32.561', '2026-12-29 09:05:22.136', 21, '2026-12-29 09:05:32.561', NULL, NULL),
('75f3671d-a8ea-4138-baa9-06ca87a9ee58', 1, 'a5f52100-1ad4-49e2-b308-ce49da959048', 'folder', 'SelfCloud', 'selfcloud', 0, NULL, NULL, NULL, 1, '2026-12-29 14:03:03.233', '2026-12-29 14:03:03.233', '2026-12-29 14:03:03.233', 46, NULL, NULL, NULL),
('833ca4ae-6e10-4066-b888-7a4e19381dae', 2, NULL, 'file', 'ui-check-note.txt', 'ui-check-note.txt', 42, 'text/plain', '1f/4fd4c151-ede2-4756-ae4f-9b3ae28de9d1', '1fe0848a6aa8254090b6d2c0b004202f3cfeb46f42f5da6f1a5ecc0df9470a55', 1, '2026-12-29 08:17:45.424', '2026-12-29 08:18:10.095', '2026-12-29 08:17:45.208', 19, '2026-12-29 08:18:10.095', NULL, NULL),
('920cb338-f0c9-4a21-979a-5bdf9ae33c0c', 2, NULL, 'file', 'ui-check-note.txt', 'ui-check-note.txt', 42, 'text/plain', '1f/8f728a32-eb8d-4bb4-ae19-415217084a2d', '1fe0848a6aa8254090b6d2c0b004202f3cfeb46f42f5da6f1a5ecc0df9470a55', 1, '2026-12-29 08:13:06.607', '2026-12-29 08:13:15.937', '2026-12-29 08:13:06.567', 17, '2026-12-29 08:13:15.937', NULL, NULL),
('9329ceba-361a-4afa-b0d0-deb733b5ce25', 2, 'ecd6db7e-5a7d-4715-a52a-ea92ddb45a7a', 'file', 'scratch.log', 'scratch.log', 19, 'text/plain', '7a/137b138a-c960-435e-b3ef-179bb2311266', '7ae9c830ad5c7970a9d1c4c2ec056abf2ee42b2a1bafa11800bec9ba0b9d489f', 1, '2026-12-29 08:09:47.129', '2026-12-29 08:09:47.145', '2026-12-29 07:39:47.106', 11, '2026-12-29 08:09:47.145', NULL, NULL),
('a42427fc-ee9a-4bfb-bb1d-84d728448f52', 2, NULL, 'file', 'ui-check-note.txt', 'ui-check-note.txt', 42, 'text/plain', 'users/2/1f/5b0e6d18-9729-47be-8162-c2a488c6d34c', '1fe0848a6aa8254090b6d2c0b004202f3cfeb46f42f5da6f1a5ecc0df9470a55', 1, '2026-12-29 09:36:06.762', '2026-12-29 09:36:06.762', '2026-12-29 09:36:06.503', 44, NULL, NULL, NULL),
('a5f52100-1ad4-49e2-b308-ce49da959048', 1, NULL, 'folder', 'Mobile Sync', 'mobile sync', 0, NULL, NULL, NULL, 1, '2026-12-29 14:03:01.953', '2026-12-29 14:03:01.953', '2026-12-29 14:03:01.953', 45, NULL, NULL, NULL),
('b2ca0a39-a635-4995-973d-acacd02f590f', 2, '1107085c-c7b5-40a2-acd6-aea1ac5ca091', 'file', 'clip.mp4', 'clip.mp4', 327688, 'video/mp4', 'c0/621252cc-7d53-4d09-b3b1-31d0128bbfdf', 'c0fab4b59bfbc90128b4e860101f98db1fd5b55d3f4bd366f6443a606914bdb0', 1, '2026-12-29 08:09:47.095', '2026-12-29 14:17:12.172', '2026-12-29 04:09:47.063', 50, '2026-12-29 14:17:12.172', NULL, NULL),
('b8a44bbe-cf0b-4612-8770-47a6f955bd53', 2, '1107085c-c7b5-40a2-acd6-aea1ac5ca091', 'file', 'photo.png', 'photo.png', 42121, 'image/png', '9c/0adbce6f-b6f4-41c8-9d8d-01884f6550f2', '9cb761c967e02900e361edbb9ef398d6ab1e72027ab35d017ffec49cefff3e99', 1, '2026-12-29 08:09:47.293', '2026-12-29 14:17:14.903', '2026-12-29 07:09:47.267', 51, '2026-12-29 14:17:14.903', NULL, NULL),
('cdb29cb5-e6b4-4653-be82-63d1bd08e7c9', 1, NULL, 'folder', 'Postman Demo 1798535364637', 'postman demo 1798535364637', 0, NULL, NULL, NULL, 1, '2026-12-29 09:09:24.860', '2026-12-29 09:09:25.845', '2026-12-29 09:09:24.860', 29, '2026-12-29 09:09:25.845', NULL, NULL),
('d13c9e8e-3f9d-49bb-8e28-567d324b27cd', 2, NULL, 'folder', 'Documents', 'documents', 0, NULL, NULL, NULL, 1, '2026-12-29 08:09:46.812', '2026-12-29 08:09:46.812', '2026-12-29 08:09:46.812', 2, NULL, NULL, NULL),
('d534a7b8-4b0f-407f-b8e3-a5f6f53d41f2', 2, '1107085c-c7b5-40a2-acd6-aea1ac5ca091', 'file', 'PXL_20261229_100552568.jpg', 'pxl_20261229_100552568.jpg', 2526054, 'image/jpeg', 'users/2/aa/33d7ee77-ab18-4c95-94f4-ec1e775ef648', 'aa2d37f3c525712173fbdf52fb532c256fe63ad9d1f24bab4e71fc16251f9794', 1, '2026-12-29 14:17:42.573', '2026-12-29 14:18:22.116', '2026-12-29 10:05:55.000', 53, '2026-12-29 14:18:22.116', NULL, NULL),
('d9beddcd-1d30-461e-95a7-28c86989da58', 1, NULL, 'file', 'renamed-note.txt', 'renamed-note.txt', 21, 'text/plain', 'users/1/79/43779d34-9eb9-4e19-8bdc-0b3974965324', '798a30340d2cff780d00be49790c165b1b10d418c9831c1aa197c1ec8a477d05', 3, '2026-12-29 09:11:45.087', '2026-12-29 09:11:45.628', '2026-12-29 09:11:45.523', 34, '2026-12-29 09:11:45.628', NULL, NULL),
('ecd6db7e-5a7d-4715-a52a-ea92ddb45a7a', 2, NULL, 'folder', 'Projects', 'projects', 0, NULL, NULL, NULL, 1, '2026-12-29 08:09:46.834', '2026-12-29 08:09:46.834', '2026-12-29 08:09:46.834', 3, NULL, NULL, NULL);

-- --------------------------------------------------------

--
-- Table structure for table `otp_codes`
--

CREATE TABLE `otp_codes` (
  `id` bigint(20) UNSIGNED NOT NULL,
  `user_id` int(10) UNSIGNED NOT NULL,
  `phone` varchar(20) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `code_hash` char(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `attempts` int(10) UNSIGNED NOT NULL DEFAULT 0,
  `created_at` datetime(3) NOT NULL,
  `expires_at` datetime(3) NOT NULL,
  `consumed_at` datetime(3) DEFAULT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- --------------------------------------------------------

--
-- Table structure for table `sessions`
--

CREATE TABLE `sessions` (
  `id` bigint(20) UNSIGNED NOT NULL,
  `user_id` int(10) UNSIGNED NOT NULL,
  `token_hash` char(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `created_at` datetime(3) NOT NULL,
  `expires_at` datetime(3) NOT NULL,
  `last_used_at` datetime(3) DEFAULT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

--
-- Dumping data for table `sessions`
--

INSERT INTO `sessions` (`id`, `user_id`, `token_hash`, `created_at`, `expires_at`, `last_used_at`) VALUES
(3, 2, 'b9ef0728b2d5bb420d404c2d6d9a1f54b428a2c22e6cd6586ef668fa39f3b781', '2026-12-29 08:11:51.497', '2027-01-28 08:11:51.497', '2026-12-29 08:11:51.497'),
(4, 2, '8629c873c5a0a41b580fcf1daff55f3b35bbdbcc274970a04a808368c54ae54e', '2026-12-29 08:12:02.526', '2027-01-28 08:12:02.526', '2026-12-29 08:12:02.526'),
(7, 2, '58eb1aed1d776b6e23ebf2db599ff3067dafc4f19bb529a8f66716bfb3f1896a', '2026-12-29 08:13:04.517', '2027-01-28 08:13:04.517', '2026-12-29 08:13:04.517'),
(8, 1, 'f11db6bd8dba178b4d5ba0f1854c2f3ad201209279c6a364899616ff084a898e', '2026-12-29 08:13:08.492', '2027-01-28 08:13:08.492', '2026-12-29 08:13:08.492'),
(9, 2, 'e2facbfdfd78efa9dc2e24de897fed35315f6f8a8af809602a402701202aa7d2', '2026-12-29 08:13:10.050', '2027-01-28 08:13:10.050', '2026-12-29 08:13:10.050'),
(10, 1, '326f3856a8fc6697b4165a3d0e3690f262efcb60cf7f7836ebb94237e488f1ad', '2026-12-29 08:13:11.701', '2027-01-28 08:13:11.701', '2026-12-29 08:13:11.701'),
(11, 2, '79595d142b30dd2ec3a4cfa5a6c01efa603f1f223ae7954f99ad2c8d395329d9', '2026-12-29 08:13:13.317', '2027-01-28 08:13:13.317', '2026-12-29 08:13:13.317'),
(14, 2, '251b330c9bdac1a29122a691b78219a108123607d47b4b0a94b9de3e1ea06d48', '2026-12-29 08:17:42.202', '2027-01-28 08:17:42.202', '2026-12-29 08:17:42.202'),
(15, 1, 'f2ba64814ae6639381245e21d1acf0dc2824bf08bf0454509478e098e55bde18', '2026-12-29 08:17:50.856', '2027-01-28 08:17:50.856', '2026-12-29 08:17:50.856'),
(16, 2, '5d28f419042aa50d33db503c99712f81be92dcabe7af0e8e9bba0b6d93aa8746', '2026-12-29 08:17:54.065', '2027-01-28 08:17:54.065', '2026-12-29 08:17:54.065'),
(17, 1, 'e74788014de9826cbac6f24171abc599e7611e81608be9e077657982ff566711', '2026-12-29 08:17:57.418', '2027-01-28 08:17:57.418', '2026-12-29 08:17:57.418'),
(18, 2, '588c383d2f7b6660006f3dd15696447b3e97298146999ccea10f4134c47528cb', '2026-12-29 08:18:01.081', '2027-01-28 08:18:01.081', '2026-12-29 08:18:01.081'),
(20, 1, 'aec7fb60a07ba9e98e8e97e4c9deb0ca08a843028d2237159af97386309c0091', '2026-12-29 08:20:24.049', '2027-01-28 08:20:24.049', '2026-12-29 09:27:33.953'),
(21, 1, '39db96f28e94e5e272c3fe0e058168f81324c90a3a8776093d0d4ed60d2bbe6e', '2026-12-29 08:54:28.489', '2027-01-28 08:54:28.489', '2026-12-29 09:58:20.918'),
(23, 2, '5df0ef825d6e3c0bbb73c0e2311199f49235f844475f3f42f4296e2478a49f3a', '2026-12-29 09:05:19.893', '2027-01-28 09:05:19.893', '2026-12-29 09:05:19.893'),
(24, 1, 'c956cc831ff0200a924f9dbbf63023111efa83caefa55d1bf3bf2ce14569b73f', '2026-12-29 09:05:24.323', '2027-01-28 09:05:24.323', '2026-12-29 09:05:24.323'),
(25, 2, 'b931d868db7d575dc6e5773258c4fc44bd14d400ad0b686567307cb4d1c6bbb4', '2026-12-29 09:05:26.155', '2027-01-28 09:05:26.155', '2026-12-29 09:05:26.155'),
(26, 1, 'ce7811972087bd6b491b06048228ef12cec7716b4d27e60ea544cdb0e83db82d', '2026-12-29 09:05:28.162', '2027-01-28 09:05:28.162', '2026-12-29 09:05:28.162'),
(27, 2, '3db6e31dcc35f5e02912da49056dca9855ff187f382b0173f8d6d9d79338f745', '2026-12-29 09:05:29.644', '2027-01-28 09:05:29.644', '2026-12-29 09:05:29.644'),
(30, 2, '6ee47c8b53fcfa67b21d63b6715c123b416d116f546ad909b70c0447f52f6839', '2026-12-29 09:06:04.631', '2027-01-28 09:06:04.631', '2026-12-29 09:06:04.631'),
(31, 1, '5655285dc6fb9d885af70311ce23282a38f8386132dacc89d1423eb23e7c9b43', '2026-12-29 09:06:06.524', '2027-01-28 09:06:06.524', '2026-12-29 09:06:06.524'),
(32, 1, '829cf4e1f6de6bee8ff00dd5d7e9db1201dd0d9632fdc4a86041cf9e5f09dbdb', '2026-12-29 09:06:08.239', '2027-01-28 09:06:08.239', '2026-12-29 09:06:08.239'),
(38, 1, 'b48119f4321e6eb605e5d3a8a34b6d52b8116356a96e78d95f6354089fa8dc73', '2026-12-29 09:06:15.241', '2027-01-28 09:06:15.241', '2026-12-29 09:06:15.241'),
(50, 1, '717426e4df63d50202a6715bd8c746466bb3ee6f67f696d50a8cdc4a808d44b9', '2026-12-29 09:33:55.522', '2027-01-28 09:33:55.522', '2026-12-29 09:33:55.522'),
(51, 1, '490554a4f45db29ed86ddf6a934abbbc304739a10d3f0876f2be1f8bd7ce7c7c', '2026-12-29 09:33:56.896', '2027-01-28 09:33:56.896', '2026-12-29 09:33:56.896'),
(61, 1, '13dd48d9251039ecd36cc4bbe4d9f2a9a87f4923ef0ec91bf3a9737a69a098cb', '2026-12-29 09:34:52.757', '2027-01-28 09:34:52.757', '2026-12-29 09:34:52.757'),
(62, 1, '8fcc369e918835dbda65b9538ece438ae0a5e98c796e06591f6c03f7902b61e4', '2026-12-29 09:34:54.551', '2027-01-28 09:34:54.551', '2026-12-29 09:34:54.551'),
(67, 2, '1b8644f31df74a6093f19d39b3fe4537d6134171e5aebcf17fdb8e4c0c2824d0', '2026-12-29 09:36:03.919', '2027-01-28 09:36:03.919', '2026-12-29 09:36:03.919'),
(68, 1, '9506244acf65b4e019bf45b1ca5be00ec3a965ed8c35bfe823d82d29348e03df', '2026-12-29 09:36:09.206', '2027-01-28 09:36:09.206', '2026-12-29 09:36:09.206'),
(69, 2, 'f06b30e9e105e3d2b2c0f8e969ded8a7fd65e8b414655a7ea82b38c79610af24', '2026-12-29 09:36:11.308', '2027-01-28 09:36:11.308', '2026-12-29 09:36:11.308'),
(70, 1, '7b83691b6cf7cd9a07f302af1260f91b19786af58f0f7cc629735704d1fdbc38', '2026-12-29 09:36:13.795', '2027-01-28 09:36:13.795', '2026-12-29 09:36:13.795'),
(73, 1, '8ab8960af7a2b6325bd2aa8f97347189af7b4b6e3e3fd6ad6f64a9aa11cc611d', '2026-12-29 13:40:37.153', '2027-01-28 13:40:37.153', '2026-12-29 13:40:37.153'),
(74, 1, '6926c5d1a2a636e610ebd6f738680ce414dc9893f80224f34484b032e361c0b5', '2026-12-29 13:44:44.042', '2027-01-28 13:44:44.042', '2026-12-29 13:44:44.042'),
(76, 1, '2610408d32b70f6a11bb71e56fb38d46b67ac0e8fbf6c5b38651d32eb92213f7', '2026-12-29 13:59:13.804', '2027-01-28 13:59:13.804', '2026-12-29 13:59:13.804'),
(80, 2, 'b313a37dd184856105126626394467559cc0e6c30d915abeb0fe59fd56167e7a', '2026-12-29 14:19:23.840', '2027-01-28 14:19:23.840', '2026-12-29 14:19:23.840');

-- --------------------------------------------------------

--
-- Table structure for table `sms_settings`
--

CREATE TABLE `sms_settings` (
  `id` tinyint(3) UNSIGNED NOT NULL,
  `enabled` tinyint(1) DEFAULT NULL,
  `api_url` varchar(512) DEFAULT NULL,
  `api_token` varchar(512) DEFAULT NULL,
  `sender_id` varchar(64) DEFAULT NULL,
  `timeout_ms` int(10) UNSIGNED DEFAULT NULL,
  `otp_ttl_seconds` int(10) UNSIGNED DEFAULT NULL,
  `otp_cooldown_seconds` int(10) UNSIGNED DEFAULT NULL,
  `otp_max_attempts` int(10) UNSIGNED DEFAULT NULL,
  `updated_at` datetime(3) NOT NULL,
  `updated_by` int(10) UNSIGNED DEFAULT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb3 COLLATE=utf8mb3_general_ci;

--
-- Dumping data for table `sms_settings`
--

INSERT INTO `sms_settings` (`id`, `enabled`, `api_url`, `api_token`, `sender_id`, `timeout_ms`, `otp_ttl_seconds`, `otp_cooldown_seconds`, `otp_max_attempts`, `updated_at`, `updated_by`) VALUES
(1, 1, 'https://sms.serverclub.lk/api/http/sms/send', '68|eGbjHZailNKFrO31CCqgg8eTngX0KncFUpMy2eJj413dd5fe', 'SC-Dev', 10000, 600, 60, 5, '2026-12-29 13:56:46.178', 1);

-- --------------------------------------------------------

--
-- Table structure for table `users`
--

CREATE TABLE `users` (
  `id` int(10) UNSIGNED NOT NULL,
  `username` varchar(64) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL,
  `password_hash` varchar(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL,
  `role` varchar(20) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'user',
  `phone` varchar(20) CHARACTER SET ascii COLLATE ascii_bin DEFAULT NULL,
  `created_at` datetime(3) NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb3 COLLATE=utf8mb3_general_ci;

--
-- Dumping data for table `users`
--

INSERT INTO `users` (`id`, `username`, `password_hash`, `role`, `phone`, `created_at`) VALUES
(1, 'Super Admin', 'scrypt$16384$8$1$mtIrnCqQ1f5uYMGVukxpaQ$67MOXsbvQWuMeoz_N-TdnqcbXkFSDYJ-Uu-cKtf0PjQrbdAH6_NaipHStbBG259tGGm8CcGfD109lGOkHfDbDw', 'super_admin', '94778631663', '2026-12-29 08:06:38.985'),
(2, 'Chathu Pathirana', 'scrypt$16384$8$1$veyKjfYbFdo91ZawkWLrmg$qUGugP2iXh9PqrG6FxOfN3xWHE18ygKhX3n3UKEiOUja4jnut2tBXfjPhLz0mdxIlJbL1D_zgj7beJi-AJhrQQ', 'user', '94703268696', '2026-12-29 08:09:41.039');

--
-- Indexes for dumped tables
--

--
-- Indexes for table `changes`
--
ALTER TABLE `changes`
  ADD PRIMARY KEY (`id`),
  ADD KEY `idx_changes_owner_id` (`owner_id`,`id`);

--
-- Indexes for table `counters`
--
ALTER TABLE `counters`
  ADD PRIMARY KEY (`name`);

--
-- Indexes for table `nodes`
--
ALTER TABLE `nodes`
  ADD PRIMARY KEY (`id`),
  ADD UNIQUE KEY `uq_nodes_active_name` (`owner_id`,`active_name_key`),
  ADD UNIQUE KEY `uq_nodes_share_token` (`share_token`),
  ADD KEY `idx_nodes_parent` (`owner_id`,`parent_id`,`deleted_at`),
  ADD KEY `idx_nodes_type` (`owner_id`,`type`,`deleted_at`),
  ADD KEY `idx_nodes_hash` (`owner_id`,`hash`);

--
-- Indexes for table `otp_codes`
--
ALTER TABLE `otp_codes`
  ADD PRIMARY KEY (`id`),
  ADD KEY `idx_otp_user` (`user_id`,`id`),
  ADD KEY `idx_otp_expires` (`expires_at`);

--
-- Indexes for table `sessions`
--
ALTER TABLE `sessions`
  ADD PRIMARY KEY (`id`),
  ADD UNIQUE KEY `uq_sessions_token_hash` (`token_hash`),
  ADD KEY `idx_sessions_user` (`user_id`),
  ADD KEY `idx_sessions_expires` (`expires_at`);

--
-- Indexes for table `sms_settings`
--
ALTER TABLE `sms_settings`
  ADD PRIMARY KEY (`id`),
  ADD KEY `fk_sms_settings_user` (`updated_by`);

--
-- Indexes for table `users`
--
ALTER TABLE `users`
  ADD PRIMARY KEY (`id`),
  ADD UNIQUE KEY `uq_users_username` (`username`),
  ADD UNIQUE KEY `uq_users_phone` (`phone`);

--
-- AUTO_INCREMENT for dumped tables
--

--
-- AUTO_INCREMENT for table `otp_codes`
--
ALTER TABLE `otp_codes`
  MODIFY `id` bigint(20) UNSIGNED NOT NULL AUTO_INCREMENT, AUTO_INCREMENT=6;

--
-- AUTO_INCREMENT for table `sessions`
--
ALTER TABLE `sessions`
  MODIFY `id` bigint(20) UNSIGNED NOT NULL AUTO_INCREMENT, AUTO_INCREMENT=81;

--
-- AUTO_INCREMENT for table `users`
--
ALTER TABLE `users`
  MODIFY `id` int(10) UNSIGNED NOT NULL AUTO_INCREMENT, AUTO_INCREMENT=3;

--
-- Constraints for dumped tables
--

--
-- Constraints for table `changes`
--
ALTER TABLE `changes`
  ADD CONSTRAINT `fk_changes_owner` FOREIGN KEY (`owner_id`) REFERENCES `users` (`id`) ON DELETE CASCADE;

--
-- Constraints for table `nodes`
--
ALTER TABLE `nodes`
  ADD CONSTRAINT `fk_nodes_owner` FOREIGN KEY (`owner_id`) REFERENCES `users` (`id`) ON DELETE CASCADE;

--
-- Constraints for table `otp_codes`
--
ALTER TABLE `otp_codes`
  ADD CONSTRAINT `fk_otp_user` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE CASCADE;

--
-- Constraints for table `sessions`
--
ALTER TABLE `sessions`
  ADD CONSTRAINT `fk_sessions_user` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE CASCADE;

--
-- Constraints for table `sms_settings`
--
ALTER TABLE `sms_settings`
  ADD CONSTRAINT `fk_sms_settings_user` FOREIGN KEY (`updated_by`) REFERENCES `users` (`id`) ON DELETE SET NULL;
COMMIT;

/*!40101 SET CHARACTER_SET_CLIENT=@OLD_CHARACTER_SET_CLIENT */;
/*!40101 SET CHARACTER_SET_RESULTS=@OLD_CHARACTER_SET_RESULTS */;
/*!40101 SET COLLATION_CONNECTION=@OLD_COLLATION_CONNECTION */;
