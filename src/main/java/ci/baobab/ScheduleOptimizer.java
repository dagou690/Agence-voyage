package ci.baobab;

import java.time.LocalDate;
import java.time.format.DateTimeParseException;
import java.util.*;

/** Global maximum-coverage assignment with workload balancing as a secondary objective. */
public final class ScheduleOptimizer {
    private ScheduleOptimizer() {}

    public static class AgencySnapshot {
        public String agency;
        public List<Flight> flights = new ArrayList<>();
        public List<Pilot> pilots = new ArrayList<>();
        public List<Unavailability> unavailabilities = new ArrayList<>();
        public List<Assignment> assignments = new ArrayList<>();
    }

    public static class Flight {
        public String id;
        public String route;
        public String departure;
    }

    public static class Pilot {
        public int id;
        public String key;
        public String name;
    }

    public static class Unavailability {
        public String pilotKey;
        public String day;
    }

    public static class Assignment {
        public String flightId;
        public String pilotKey;
    }

    public static class Result {
        public Map<String, Map<String, String>> assignmentsByAgency = new LinkedHashMap<>();
        public int assignedFlights;
        public int totalFlights;
        public int pilotsUsed;
    }

    private static final class FlightGroup {
        final String id;
        final String route;
        final String departure;
        final String day;
        final Set<String> agencies = new TreeSet<>();
        Set<String> candidates = new TreeSet<>();

        FlightGroup(Flight flight) throws OptimizationException {
            id = flight.id;
            route = flight.route;
            departure = flight.departure;
            try {
                if (departure == null || departure.length() < 10) throw new DateTimeParseException("missing date", "", 0);
                day = LocalDate.parse(departure.substring(0, 10)).toString();
            } catch (DateTimeParseException e) {
                throw new OptimizationException("Date de départ invalide pour le vol " + id + ".");
            }
        }
    }

    public static class OptimizationException extends Exception {
        public OptimizationException(String message) { super(message); }
    }

    public static Result optimize(List<AgencySnapshot> snapshots) throws OptimizationException {
        if (snapshots == null || snapshots.isEmpty()) throw new OptimizationException("Aucune agence à optimiser.");

        Map<String, AgencySnapshot> agencies = new TreeMap<>();
        Map<String, FlightGroup> flights = new TreeMap<>();
        Map<String, Set<String>> pilotsByAgency = new TreeMap<>();
        Map<String, Set<String>> unavailableByPilot = new HashMap<>();
        Map<String, String> previousAssignment = new HashMap<>();
        Set<String> conflictingPreviousAssignments = new HashSet<>();

        for (AgencySnapshot snapshot : snapshots) {
            if (snapshot == null || snapshot.agency == null || snapshot.agency.isBlank())
                throw new OptimizationException("Une agence a fourni un identifiant invalide.");
            if (agencies.putIfAbsent(snapshot.agency, snapshot) != null)
                throw new OptimizationException("Identifiant d'agence en double : " + snapshot.agency + ".");

            Set<String> agencyPilots = new TreeSet<>();
            for (Pilot pilot : safe(snapshot.pilots)) {
                if (pilot.key == null || pilot.key.isBlank())
                    throw new OptimizationException("Identité de pilote invalide dans l'agence " + snapshot.agency + ".");
                agencyPilots.add(pilot.key);
            }
            pilotsByAgency.put(snapshot.agency, agencyPilots);

            for (Flight flight : safe(snapshot.flights)) {
                if (flight.id == null || flight.id.isBlank() || flight.route == null || flight.departure == null)
                    throw new OptimizationException("Un vol contient des informations incomplètes dans l'agence " + snapshot.agency + ".");
                FlightGroup group = flights.get(flight.id);
                if (group == null) {
                    group = new FlightGroup(flight);
                    flights.put(flight.id, group);
                } else if (!group.route.equals(flight.route) || !group.departure.equals(flight.departure)) {
                    throw new OptimizationException("Les agences ne partagent pas les mêmes informations pour le vol " + flight.id + ".");
                }
                group.agencies.add(snapshot.agency);
            }

            for (Unavailability unavailability : safe(snapshot.unavailabilities)) {
                if (unavailability.pilotKey != null && unavailability.day != null)
                    unavailableByPilot.computeIfAbsent(unavailability.pilotKey, ignored -> new HashSet<>())
                            .add(unavailability.day);
            }

            for (Assignment assignment : safe(snapshot.assignments)) {
                if (assignment.flightId == null || assignment.pilotKey == null) continue;
                String previous = previousAssignment.putIfAbsent(assignment.flightId, assignment.pilotKey);
                if (previous != null && !previous.equals(assignment.pilotKey))
                    conflictingPreviousAssignments.add(assignment.flightId);
            }
        }

        for (FlightGroup flight : flights.values()) {
            boolean firstAgency = true;
            Set<String> commonPilots = new TreeSet<>();
            for (String agency : flight.agencies) {
                Set<String> agencyPilots = pilotsByAgency.getOrDefault(agency, Collections.emptySet());
                if (firstAgency) {
                    commonPilots.addAll(agencyPilots);
                    firstAgency = false;
                } else {
                    commonPilots.retainAll(agencyPilots);
                }
            }
            String previous = conflictingPreviousAssignments.contains(flight.id) ? null : previousAssignment.get(flight.id);
            for (String pilotKey : commonPilots) {
                if (!unavailableByPilot.getOrDefault(pilotKey, Collections.emptySet()).contains(flight.day))
                    flight.candidates.add(pilotKey);
            }
            if (previous != null && !flight.candidates.contains(previous)) previousAssignment.remove(flight.id);
        }

        Set<String> pilotKeys = new TreeSet<>();
        Set<PilotDay> pilotDays = new TreeSet<>(Comparator.comparing(PilotDay::key));
        for (FlightGroup flight : flights.values()) {
            for (String pilotKey : flight.candidates) {
                pilotKeys.add(pilotKey);
                pilotDays.add(new PilotDay(pilotKey, flight.day));
            }
        }

        int nextNode = 2;
        int source = 0, sink = 1;
        Map<String, Integer> flightNodes = new TreeMap<>();
        Map<String, Integer> pilotNodes = new TreeMap<>();
        Map<PilotDay, Integer> pilotDayNodes = new HashMap<>();
        for (String flightId : flights.keySet()) flightNodes.put(flightId, nextNode++);
        for (String pilotKey : pilotKeys) pilotNodes.put(pilotKey, nextNode++);
        for (PilotDay pilotDay : pilotDays) pilotDayNodes.put(pilotDay, nextNode++);

        MinCostFlow flow = new MinCostFlow(nextNode);
        Map<String, List<Choice>> choicesByFlight = new HashMap<>();
        for (FlightGroup flight : flights.values()) {
            flow.addEdge(source, flightNodes.get(flight.id), 1, 0);
            String previous = conflictingPreviousAssignments.contains(flight.id) ? null : previousAssignment.get(flight.id);
            for (String pilotKey : flight.candidates) {
                PilotDay pilotDay = new PilotDay(pilotKey, flight.day);
                MinCostFlow.Edge edge = flow.addEdge(
                        flightNodes.get(flight.id), pilotDayNodes.get(pilotDay), 1,
                        pilotKey.equals(previous) ? 0 : 1);
                choicesByFlight.computeIfAbsent(flight.id, ignored -> new ArrayList<>())
                        .add(new Choice(pilotKey, edge));
            }
        }
        for (PilotDay pilotDay : pilotDays)
            flow.addEdge(pilotDayNodes.get(pilotDay), pilotNodes.get(pilotDay.pilotKey), 1, 0);

        long balanceWeight = flights.size() + 1L;
        for (String pilotKey : pilotKeys) {
            int pilotNode = pilotNodes.get(pilotKey);
            for (int load = 1; load <= flights.size(); load++)
                flow.addEdge(pilotNode, sink, 1, (2L * load - 1) * balanceWeight);
        }

        int assigned = flow.maxFlowMinCost(source, sink);
        Result result = new Result();
        result.totalFlights = flights.size();
        for (String agency : agencies.keySet()) result.assignmentsByAgency.put(agency, new LinkedHashMap<>());
        Set<String> usedPilots = new HashSet<>();
        for (FlightGroup flight : flights.values()) {
            String selected = null;
            for (Choice choice : choicesByFlight.getOrDefault(flight.id, Collections.emptyList())) {
                if (choice.edge.capacity == 0) { selected = choice.pilotKey; break; }
            }
            if (selected == null) continue;
            usedPilots.add(selected);
            for (String agency : flight.agencies)
                result.assignmentsByAgency.get(agency).put(flight.id, selected);
        }
        result.assignedFlights = assigned;
        result.pilotsUsed = usedPilots.size();
        return result;
    }

    private static <T> List<T> safe(List<T> values) {
        return values == null ? Collections.emptyList() : values;
    }

    private record PilotDay(String pilotKey, String day) {
        String key() { return pilotKey + "\u0000" + day; }
    }

    private record Choice(String pilotKey, MinCostFlow.Edge edge) {}

    private static final class MinCostFlow {
        private final List<List<Edge>> graph;

        MinCostFlow(int nodes) {
            graph = new ArrayList<>(nodes);
            for (int i = 0; i < nodes; i++) graph.add(new ArrayList<>());
        }

        Edge addEdge(int from, int to, int capacity, long cost) {
            Edge forward = new Edge(to, graph.get(to).size(), capacity, cost);
            Edge reverse = new Edge(from, graph.get(from).size(), 0, -cost);
            graph.get(from).add(forward);
            graph.get(to).add(reverse);
            return forward;
        }

        int maxFlowMinCost(int source, int sink) {
            int flow = 0, nodes = graph.size();
            long[] potential = new long[nodes];
            long infinity = Long.MAX_VALUE / 4;
            while (true) {
                long[] distance = new long[nodes];
                int[] previousNode = new int[nodes], previousEdge = new int[nodes];
                Arrays.fill(distance, infinity);
                Arrays.fill(previousNode, -1);
                distance[source] = 0;
                PriorityQueue<State> queue = new PriorityQueue<>(
                        Comparator.comparingLong(State::distance).thenComparingInt(State::node));
                queue.add(new State(source, 0));
                while (!queue.isEmpty()) {
                    State state = queue.poll();
                    if (state.distance != distance[state.node]) continue;
                    List<Edge> edges = graph.get(state.node);
                    for (int i = 0; i < edges.size(); i++) {
                        Edge edge = edges.get(i);
                        if (edge.capacity == 0) continue;
                        long candidate = state.distance + edge.cost + potential[state.node] - potential[edge.to];
                        if (candidate < distance[edge.to]) {
                            distance[edge.to] = candidate;
                            previousNode[edge.to] = state.node;
                            previousEdge[edge.to] = i;
                            queue.add(new State(edge.to, candidate));
                        }
                    }
                }
                if (previousNode[sink] < 0) break;
                for (int i = 0; i < nodes; i++) if (distance[i] < infinity) potential[i] += distance[i];
                for (int node = sink; node != source; node = previousNode[node]) {
                    Edge edge = graph.get(previousNode[node]).get(previousEdge[node]);
                    edge.capacity--;
                    graph.get(node).get(edge.reverse).capacity++;
                }
                flow++;
            }
            return flow;
        }

        private static final class Edge {
            final int to;
            final int reverse;
            int capacity;
            final long cost;

            Edge(int to, int reverse, int capacity, long cost) {
                this.to = to; this.reverse = reverse; this.capacity = capacity; this.cost = cost;
            }
        }

        private record State(int node, long distance) {}
    }
}
