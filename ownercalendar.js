let calendarClient;
let categories = [];
let classes = [];
let trainers = [];
let schedules = [];
let specialEvents = [];
let selectedDate = new Date();

const monthSelect = document.getElementById("month-select");
const calendarYear = document.getElementById("calendar-year");
const calendar = document.querySelector(".big-calendar");

const eventType = document.getElementById("event-type");
const trainerSelect = document.getElementById("trainer");
const startTime = document.getElementById("start-time");
const endTime = document.getElementById("end-time");
const saveButton = document.getElementById("save-event");

const classField = document.getElementById("class-field");
const classSelect = document.getElementById("class-select");
const titleField = document.getElementById("event-title-field");
const eventTitle = document.getElementById("event-title");
const descriptionField = document.getElementById("description-field");
const eventDescription = document.getElementById("event-description");

const eventForm = document.getElementById("event-form");
const scheduleTitle = document.getElementById("schedule-title");
const emptyMessage = document.getElementById("empty-message");
const eventList = document.getElementById("event-list");

async function startCalendar() {
    await window.GTG_SUPABASE_READY;
    calendarClient = window.GTG_SUPABASE;

    await loadCategories();
    await loadClasses();
    await loadTrainers();

    populateActivityOptions();
    setupCalendar();

    await loadCalendarData();
    renderCalendar();
    showSelectedDate();

    eventType.addEventListener("change", updateFormFields);
    classSelect.addEventListener("change", updateFormFields);
    saveButton.addEventListener("click", saveEvent);
    eventForm.addEventListener("submit", function (event) {
    event.preventDefault();
    });

    monthSelect.addEventListener("change", async function () {
        const displayed = getDisplayedDate();
        if (
            selectedDate.getMonth() !== displayed.month ||
            selectedDate.getFullYear() !== displayed.year
        ) {
        selectedDate = new Date(displayed.year, displayed.month, 1);
        }
        await loadCalendarData();
        renderCalendar();
        showSelectedDate();
    });
}

async function loadCategories() {
    const { data, error } = await calendarClient
        .from("tbl_classcategory")
        .select("classcategoryid, categoryname, class_key")
        .order("classcategoryid");

    if (error) {
        console.error("Error loading categories:", error);
        return;
    }

    categories = data || [];
}

async function loadClasses() {
    const { data, error } = await calendarClient
        .from("tbl_classes")
        .select("classesid, classcategoryid, classesname, status")
        .order("classesname");

    if (error) {
        console.error("Error loading classes:", error);
        return;
    }

    classes = data || [];
}

async function loadTrainers() {
    const { data, error } = await calendarClient
        .from("tbl_trainer")
        .select("trainerid, employeeid, specialty");

    if (error) {
        console.error("Error loading trainers:", error);
        return;
    }

    const { data: employees, error: employeeError } = await calendarClient
        .from("tbl_employee")
        .select("employeeid, firstname, lastname");

    if (employeeError) {
        console.error("Error loading employees:", employeeError);
        return;
    }

    trainers = (data || []).map(function (trainer) {
        const employee = (employees || []).find(function (item) {
            return item.employeeid === trainer.employeeid;
        });

        return {
            trainerid: trainer.trainerid,
            name: employee
                ? employee.firstname + " " + employee.lastname
                : "Trainer " + trainer.trainerid
        };
    });

    trainerSelect.innerHTML = '<option value="">Select Trainer</option>';

    trainers.forEach(function (trainer) {
        const option = document.createElement("option");
        option.value = trainer.trainerid;
        option.textContent = trainer.name;
        trainerSelect.appendChild(option);
    });
}

function populateActivityOptions() {
    eventType.innerHTML = '<option value="">Select Activity</option>';

    categories.forEach(function (category) {
        const option = document.createElement("option");

        option.value = "category:" + category.classcategoryid;
        option.textContent = category.categoryname;

        eventType.appendChild(option);
    });

    const trainingOption = document.createElement("option");
    trainingOption.value = "training";
    trainingOption.textContent = "Personal Training";
    eventType.appendChild(trainingOption);

    const maintenanceOption = document.createElement("option");
    maintenanceOption.value = "maintenance";
    maintenanceOption.textContent = "Maintenance";
    eventType.appendChild(maintenanceOption);

    const holidayOption = document.createElement("option");
    holidayOption.value = "holiday";
    holidayOption.textContent = "Holiday";
    eventType.appendChild(holidayOption);
}

function updateFormFields() {
    const value = eventType.value;
    const categoryId = value.startsWith("category:")
        ? Number(value.split(":")[1])
        : null;

    const isCategory = categoryId !== null;
    const isTraining = value === "training";
    const isSpecialEvent = value === "maintenance" || value === "holiday";

    const availableClasses = classes.filter(function (item) {
        return item.classcategoryid === categoryId &&
            item.status !== "Inactive";
    });

    classSelect.innerHTML = '<option value="">No specific class</option>';

    availableClasses.forEach(function (item) {
        const option = document.createElement("option");
        option.value = item.classesid;
        option.textContent = item.classesname;
        classSelect.appendChild(option);
    });

    classField.style.display =
        isCategory && availableClasses.length > 0 ? "block" : "none";

    trainerSelect.parentElement.style.display =
        isTraining || (isCategory && categoryId !== 1) ? "block" : "none";

    titleField.style.display = isSpecialEvent ? "block" : "none";
    descriptionField.style.display = isSpecialEvent ? "block" : "none";

    if (value === "holiday") {
        eventTitle.placeholder = "Enter holiday name";
    } else if (value === "maintenance") {
        eventTitle.placeholder = "Enter maintenance activity";
    }
}

function setupCalendar() {
    if (!monthSelect.options.length) {
        const monthNames = [
            "January", "February", "March", "April",
            "May", "June", "July", "August",
            "September", "October", "November", "December"
        ];

        monthNames.forEach(function (month, index) {
            const option = document.createElement("option");
            option.value = index;
            option.textContent = month;
            monthSelect.appendChild(option);
        });
    }

    monthSelect.value = new Date().getMonth();
    calendarYear.textContent = new Date().getFullYear();

    selectedDate = new Date();
}

function getDisplayedDate() {
    const month = Number(monthSelect.value);
    const year = Number(calendarYear.textContent);

    return {
        month: month,
        year: year
    };
}

function formatDate(date) {
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, "0");
    const day = String(date.getDate()).padStart(2, "0");

    return year + "-" + month + "-" + day;
}

async function loadCalendarData() {
    const displayed = getDisplayedDate();

    const firstDay = formatDate(
        new Date(displayed.year, displayed.month, 1)
    );

    const lastDay = formatDate(
        new Date(displayed.year, displayed.month + 1, 0)
    );

    const { data: scheduleData, error: scheduleError } = await calendarClient
        .from("tbl_schedule")
        .select("scheduleid, classesid, classcategoryid, trainerid, scheduledate, time, duration_minutes")
        .gte("scheduledate", firstDay)
        .lte("scheduledate", lastDay);

    if (scheduleError) {
        console.error("Error loading schedules:", scheduleError);
        schedules = [];
    } else {
        schedules = scheduleData || [];
    }

    const { data: eventData, error: eventError } = await calendarClient
        .from("tbl_calendar_event")
        .select("*")
        .gte("eventdate", firstDay)
        .lte("eventdate", lastDay);

    if (eventError) {
        console.error("Error loading calendar events:", eventError);
        specialEvents = [];
    } else {
        specialEvents = eventData || [];
    }
}

function renderCalendar() {
    const displayed = getDisplayedDate();

    const year = displayed.year;
    const month = displayed.month;

    const firstWeekday = new Date(year, month, 1).getDay();
    const daysInMonth = new Date(year, month + 1, 0).getDate();

    calendar.innerHTML = "";

    const weekdays = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

    weekdays.forEach(function (day) {
        const heading = document.createElement("div");
        heading.className = "big-calendar__weekday";
        heading.textContent = day;
        calendar.appendChild(heading);
    });

    for (let i = 0; i < firstWeekday; i++) {
        const blank = document.createElement("div");
        blank.className = "big-calendar__cell is-empty";
        calendar.appendChild(blank);
    }

    for (let day = 1; day <= daysInMonth; day++) {
        const date = new Date(year, month, day);
        const dateKey = formatDate(date);

        const cell = document.createElement("div");
        cell.className = "big-calendar__cell";
        cell.dataset.date = dateKey;

        const today = formatDate(new Date());

        if (dateKey === today) {
            cell.classList.add("is-today");
        }

        if (dateKey === formatDate(selectedDate)) {
            cell.classList.add("is-selected");
        }

        const number = document.createElement("span");
        number.className = "calendar-day-number";
        number.textContent = day;
        cell.appendChild(number);

        const daySchedules = schedules.filter(function (item) {
            return item.scheduledate === dateKey;
        });

        const dayEvents = specialEvents.filter(function (item) {
            return item.eventdate === dateKey;
        });

        if (daySchedules.length + dayEvents.length > 0) {
            const count = document.createElement("span");
            count.className = "calendar-event-count";
            count.textContent = daySchedules.length + dayEvents.length;
            cell.appendChild(count);
        }

        cell.addEventListener("click", function () {
            selectedDate = date;
            renderCalendar();
            showSelectedDate();
        });

        calendar.appendChild(cell);
    }
}

function getCategoryName(categoryId) {
    const category = categories.find(function (item) {
        return item.classcategoryid === categoryId;
    });

    return category ? category.categoryname : "Activity";
}

function getClassName(classId) {
    const item = classes.find(function (classItem) {
        return classItem.classesid === classId;
    });

    return item ? item.classesname : "";
}

function getTrainerName(trainerId) {
    const trainer = trainers.find(function (item) {
        return item.trainerid === trainerId;
    });

    return trainer ? trainer.name : "";
}

function addMinutes(time, minutes) {
    const parts = time.split(":");
    const date = new Date();

    date.setHours(Number(parts[0]), Number(parts[1]), 0, 0);
    date.setMinutes(date.getMinutes() + minutes);

    return String(date.getHours()).padStart(2, "0") + ":" +
        String(date.getMinutes()).padStart(2, "0");
}

function showSelectedDate() {
    eventForm.style.display = "block";
    const dateKey = formatDate(selectedDate);

    scheduleTitle.textContent = selectedDate.toLocaleDateString(
        "en-US",
        {
            month: "long",
            day: "numeric",
            year: "numeric"
        }
    );

    eventList.innerHTML = "";

    const daySchedules = schedules.filter(function (item) {
        return item.scheduledate === dateKey;
    });

    const dayEvents = specialEvents.filter(function (item) {
        return item.eventdate === dateKey;
    });

    if (daySchedules.length === 0 && dayEvents.length === 0) {
        emptyMessage.style.display = "block";
    } else {
        emptyMessage.style.display = "none";
    }

    daySchedules.forEach(function (item) {
        const categoryName = item.classcategoryid
            ? getCategoryName(item.classcategoryid)
            : "Personal Training";

        const className = getClassName(item.classesid);
        const trainerName = getTrainerName(item.trainerid);

        const end = addMinutes(item.time, item.duration_minutes);

        const card = document.createElement("div");
        card.className = "event-card";

        const heading = document.createElement("strong");
        heading.textContent = className || categoryName;

        const details = document.createElement("p");
        details.textContent =
            categoryName + " | " +
            item.time.slice(0, 5) + " - " + end.slice(0, 5);

        card.appendChild(heading);
        card.appendChild(details);

        if (trainerName) {
            const trainerText = document.createElement("p");
            trainerText.textContent = "Trainer: " + trainerName;
            card.appendChild(trainerText);
        }

        eventList.appendChild(card);
    });

    dayEvents.forEach(function (item) {
        const card = document.createElement("div");
        card.className = "event-card";

        const heading = document.createElement("strong");
        heading.textContent = item.eventtitle;

        const details = document.createElement("p");
        details.textContent =
            item.eventtype + " | " +
            item.starttime.slice(0, 5) + " - " +
            item.endtime.slice(0, 5);

        card.appendChild(heading);
        card.appendChild(details);

        if (item.description) {
            const description = document.createElement("p");
            description.textContent = item.description;
            card.appendChild(description);
        }

        eventList.appendChild(card);
    });
}

async function saveEvent() {
    const value = eventType.value;

    if (!value) {
        alert("Please select an activity.");
        return;
    }

    if (!startTime.value || !endTime.value) {
        alert("Please enter the start and end times.");
        return;
    }

    if (endTime.value <= startTime.value) {
        alert("End time must be later than start time.");
        return;
    }

    const dateKey = formatDate(selectedDate);

    const startParts = startTime.value.split(":");
    const endParts = endTime.value.split(":");

    const startMinutes =
        Number(startParts[0]) * 60 + Number(startParts[1]);

    const endMinutes =
        Number(endParts[0]) * 60 + Number(endParts[1]);

    const duration = endMinutes - startMinutes;

    const isCategory = value.startsWith("category:");
    const isTraining = value === "training";
    const isSpecialEvent =
        value === "maintenance" || value === "holiday";

    if (isSpecialEvent) {
        if (!eventTitle.value.trim()) {
            alert("Please enter an event title.");
            return;
        }

        const { data: userId, error: userError } =
            await calendarClient.rpc("current_user_id");

        if (userError || !userId) {
            console.error("Unable to identify the current user:", userError);
            alert("Unable to identify your account. Please log in again.");
            return;
        }

        const { error } = await calendarClient
            .from("tbl_calendar_event")
            .insert({
                eventtype: value === "holiday" ? "Holiday" : "Maintenance",
                eventtitle: eventTitle.value.trim(),
                eventdate: dateKey,
                starttime: startTime.value,
                endtime: endTime.value,
                description: eventDescription.value.trim() || null,
                createdby: userId
            });

        if (error) {
            console.error(error);
            alert("Unable to save event. Check the console for details.");
            return;
        }
    } else {
        const categoryId = isCategory
            ? Number(value.split(":")[1])
            : null;

        const classId = classSelect.value
            ? Number(classSelect.value)
            : null;

        const trainerId = trainerSelect.value
            ? Number(trainerSelect.value)
            : null;

        if (isTraining && !trainerId) {
            alert("Please select a trainer.");
            return;
        }

        if (isCategory && categoryId !== 1 && !trainerId) {
            alert("Please select a trainer for this activity.");
            return;
        }

        if (classId) {
            const selectedClass = classes.find(function (item) {
                return item.classesid === classId;
            });

            if (!selectedClass || selectedClass.classcategoryid !== categoryId) {
                alert("The selected class does not match the activity category.");
                return;
            }
        }

        const { error } = await calendarClient
            .from("tbl_schedule")
            .insert({
                classcategoryid: categoryId,
                classesid: classId,
                trainerid: trainerId,
                scheduledate: dateKey,
                time: startTime.value,
                duration_minutes: duration
            });

        if (error) {
            console.error(error);
            alert("Unable to save schedule. Check the console for details.");
            return;
        }
    }

    alert("Event saved successfully.");

    eventForm.reset();
    updateFormFields();

    await loadCalendarData();
    renderCalendar();
    showSelectedDate();
}

startCalendar().catch(function (error) {
    console.error("Calendar initialization error:", error);
});
