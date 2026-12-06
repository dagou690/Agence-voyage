package ci.baobab;

import org.junit.jupiter.api.Test;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.stream.Collectors;
import static org.junit.jupiter.api.Assertions.*;

class ScheduleOptimizerTest {
    private static final String DAY = "2026-12-12";

    @Test
    void maximizesCoverageAndBalancesPilotWorkload() throws Exception {
        ScheduleOptimizer.AgencySnapshot agency = agency("A", List.of(
                flight("F1", "2026-12-12 08:00"),
                flight("F2", "2026-12-12 10:00"),
                flight("F3", "2026-12-13 12:00")),
                List.of(pilot("P1"), pilot("P2")));

        ScheduleOptimizer.Result result = ScheduleOptimizer.optimize(List.of(agency));
        List<String> assigned = List.copyOf(result.assignmentsByAgency.get("A").values());
        Map<String, Long> counts = assigned.stream().collect(Collectors.groupingBy(key -> key, Collectors.counting()));

        assertEquals(3, result.assignedFlights);
        assertEquals(3, result.totalFlights);
        assertEquals(Set.of("P1", "P2"), counts.keySet());
        assertEquals(1L, Math.abs(counts.get("P1") - counts.get("P2")));
    }

    @Test
    void respectsPilotUnavailabilityAndOneFlightPerDay() throws Exception {
        ScheduleOptimizer.AgencySnapshot agency = agency("A", List.of(
                flight("F1", DAY + " 08:00"),
                flight("F2", DAY + " 10:00")),
                List.of(pilot("P1"), pilot("P2")));
        ScheduleOptimizer.Unavailability unavailable = new ScheduleOptimizer.Unavailability();
        unavailable.pilotKey = "P1"; unavailable.day = DAY;
        agency.unavailabilities = List.of(unavailable);

        ScheduleOptimizer.Result result = ScheduleOptimizer.optimize(List.of(agency));

        assertEquals(1, result.assignedFlights);
        assertEquals(Set.of("P2"), Set.copyOf(result.assignmentsByAgency.get("A").values()));
    }

    @Test
    void assignsSharedFlightConsistentlyAcrossAgencies() throws Exception {
        ScheduleOptimizer.Flight shared = flight("F1", DAY + " 08:00");
        ScheduleOptimizer.AgencySnapshot first = agency("A", List.of(shared), List.of(pilot("P1"), pilot("P2")));
        ScheduleOptimizer.AgencySnapshot second = agency("B", List.of(flight("F1", DAY + " 08:00")),
                List.of(pilot("P1"), pilot("P2")));

        ScheduleOptimizer.Result result = ScheduleOptimizer.optimize(List.of(first, second));

        assertEquals(1, result.totalFlights);
        assertEquals(1, result.assignedFlights);
        assertEquals(result.assignmentsByAgency.get("A").get("F1"), result.assignmentsByAgency.get("B").get("F1"));
    }

    @Test
    void rejectsConflictingFlightDefinitionsAcrossAgencies() {
        ScheduleOptimizer.AgencySnapshot first = agency("A", List.of(flight("F1", DAY + " 08:00")), List.of(pilot("P1")));
        ScheduleOptimizer.AgencySnapshot second = agency("B", List.of(flight("F1", DAY + " 09:00")), List.of(pilot("P1")));

        assertThrows(ScheduleOptimizer.OptimizationException.class,
                () -> ScheduleOptimizer.optimize(List.of(first, second)));
    }

    private static ScheduleOptimizer.AgencySnapshot agency(String id, List<ScheduleOptimizer.Flight> flights,
                                                             List<ScheduleOptimizer.Pilot> pilots) {
        ScheduleOptimizer.AgencySnapshot snapshot = new ScheduleOptimizer.AgencySnapshot();
        snapshot.agency = id; snapshot.flights = flights; snapshot.pilots = pilots;
        return snapshot;
    }

    private static ScheduleOptimizer.Flight flight(String id, String departure) {
        ScheduleOptimizer.Flight flight = new ScheduleOptimizer.Flight();
        flight.id = id; flight.route = "Abidjan - Paris"; flight.departure = departure;
        return flight;
    }

    private static ScheduleOptimizer.Pilot pilot(String key) {
        ScheduleOptimizer.Pilot pilot = new ScheduleOptimizer.Pilot();
        pilot.id = Integer.parseInt(key.substring(1)); pilot.key = key; pilot.name = key;
        return pilot;
    }
}
