CREATE TABLE "travel_schedules" (
    "id" TEXT NOT NULL,
    "route_code" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "seat_layout" TEXT NOT NULL,
    "operator" TEXT NOT NULL,
    "from_location" TEXT NOT NULL,
    "to_location" TEXT NOT NULL,
    "depart_date" TEXT NOT NULL,
    "depart_time" TEXT NOT NULL,
    "arrive_time" TEXT NOT NULL,
    "seat_or_class" TEXT NOT NULL,
    "price" DECIMAL(20,2) NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "travel_schedules_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "travel_schedules_route_code_depart_date_key"
  ON "travel_schedules"("route_code", "depart_date");

CREATE INDEX "travel_schedules_kind_depart_date_idx"
  ON "travel_schedules"("kind", "depart_date");
